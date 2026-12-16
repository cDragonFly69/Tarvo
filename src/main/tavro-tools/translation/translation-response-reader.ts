import type { TranslationProtocol } from '../../../shared/tavro-tools/chat-translation-contract'
import { createParser } from './eventsource-parser/parse'
import { translationJsonText } from './translation-json-text'
import { TranslationStreamError, translationStream } from './translation-stream'
import { TranslationTransportError } from './translation-transport-error'

const MAX_EVENT_CHARACTERS = 512_000,
  MAX_RESPONSE_BYTES = 4_000_000,
  MAX_JSON_RESPONSE_CHARACTERS = 1_000_000,
  MAX_TEXT_CHARACTERS = 32_000

function sanitizeDetail(value: string, key: string): string {
  let detail = value.replace(/\s+/g, ' ').trim()
  if (key) {
    detail = detail.split(key).join('[已隐藏]')
  }
  detail = detail.replace(/(Bearer\s+)[^\s]+/gi, '$1[已隐藏]')
  return detail.length > 200 ? `${detail.slice(0, 200)}…` : detail
}

function providerErrorDetail(error: unknown, key: string): string | undefined {
  if (typeof error === 'string') {
    return sanitizeDetail(error, key) || undefined
  }
  if (!error || typeof error !== 'object') {
    return undefined
  }
  const record = error as Record<string, unknown>
  const code =
    typeof record.code === 'string'
      ? record.code
      : typeof record.type === 'string'
        ? record.type
        : undefined
  const message = typeof record.message === 'string' ? record.message : undefined
  const detail = [code, message].filter((part) => part && part.trim()).join('：')
  return detail ? sanitizeDetail(detail, key) : undefined
}

function parseJsonTranslation(raw: string, key: string): string {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new TranslationTransportError('翻译 API 返回的 JSON 无法解析，原文已保留。')
  }
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    const record = parsed as Record<string, unknown>
    if (record.error !== undefined && record.error !== null) {
      const detail = providerErrorDetail(record.error, key)
      throw new TranslationTransportError(
        detail ? `翻译 API 返回错误：${detail}` : '翻译 API 返回了错误响应，原文已保留。'
      )
    }
  }
  const text = translationJsonText(parsed)
  if (text === undefined) {
    throw new TranslationTransportError('翻译 API 返回了无法识别的响应格式，原文已保留。')
  }
  return text
}

export async function readTranslationResponse(input: {
  reader: ReadableStreamDefaultReader<Uint8Array>
  protocol: TranslationProtocol
  key: string
  signal: AbortSignal
  snapshot: (text: string) => void
}): Promise<string> {
  const { reader, protocol, key, signal, snapshot } = input
  const decoder = new TextDecoder('utf-8', { fatal: true })
  const stream = translationStream(protocol)
  let output = '',
    done = false,
    bytes = 0,
    cancellation: Promise<void> | undefined
  let mode: 'pending' | 'sse' | 'json' = 'pending'
  let prefix = '',
    rawLength = 0
  const rawParts: string[] = []
  let parser: ReturnType<typeof createParser> | undefined
  const abort = () => {
    try {
      cancellation ??= reader.cancel(signal.reason)
      void cancellation.catch(() => {})
    } catch {
      // Cancellation failures must not surface over the translation error.
    }
  }
  signal.addEventListener('abort', abort, { once: true })

  const handleSseEvent = (data: string, event?: string) => {
    const trimmed = data.trim()
    if (!trimmed) {
      return
    }
    if (trimmed === '[DONE]') {
      done = true
      return
    }
    if (done) {
      if (event === 'ping' || /^\{\s*"type"\s*:\s*"ping"/.test(trimmed)) {
        return
      }
      throw new TranslationTransportError('翻译 API 结束后返回了额外数据。')
    }
    let parsed: unknown
    try {
      parsed = JSON.parse(data)
    } catch {
      throw new TranslationTransportError('翻译 API 返回了无法解析的流事件，原文已保留。')
    }
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const record = parsed as Record<string, unknown>
      if (!('type' in record) && event && event !== 'message') {
        parsed = { ...record, type: event }
      }
    }
    let result: { text: string; done: boolean }
    try {
      result = stream.consume(parsed)
    } catch (cause) {
      if (cause instanceof TranslationStreamError) {
        throw new TranslationTransportError(cause.message)
      }
      throw cause
    }
    if (result.text.length > MAX_TEXT_CHARACTERS) {
      throw new TranslationTransportError('译文超过长度上限，原文已保留。')
    }
    if (result.text !== output) {
      output = result.text
      snapshot(output)
    }
    if (result.done) {
      done = true
    }
  }

  const createSseParser = () =>
    createParser({
      maxBufferSize: MAX_EVENT_CHARACTERS,
      onError(error) {
        if (error.type === 'max-buffer-size-exceeded') {
          throw new TranslationTransportError('翻译 API 事件超过上限。')
        }
      },
      onEvent({ data, event }) {
        handleSseEvent(data, event)
      }
    })

  const appendJson = (text: string) => {
    if (rawLength + text.length > MAX_JSON_RESPONSE_CHARACTERS) {
      throw new TranslationTransportError('翻译 API 响应超过上限。')
    }
    rawParts.push(text)
    rawLength += text.length
  }

  const feedText = (text: string) => {
    if (mode === 'pending') {
      const next = prefix + text
      const trimmed = next.replace(/^﻿/, '').trimStart()
      if (!trimmed) {
        if (next.length > MAX_RESPONSE_BYTES) {
          throw new TranslationTransportError('翻译 API 响应超过上限。')
        }
        prefix = next
        return
      }
      if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
        if (next.length > MAX_JSON_RESPONSE_CHARACTERS) {
          throw new TranslationTransportError('翻译 API 响应超过上限。')
        }
        mode = 'json'
        appendJson(next)
        prefix = ''
        return
      }
      mode = 'sse'
      parser = createSseParser()
      const initial = next
      prefix = ''
      parser.feed(initial)
      return
    }
    if (mode === 'json') {
      appendJson(text)
      return
    }
    parser!.feed(text)
  }

  try {
    signal.throwIfAborted()
    while (true) {
      const part = await reader.read()
      signal.throwIfAborted()
      if (part.done) {
        break
      }
      bytes += part.value.byteLength
      if (bytes > MAX_RESPONSE_BYTES) {
        throw new TranslationTransportError('翻译 API 响应超过上限。')
      }
      feedText(decoder.decode(part.value, { stream: true }))
    }
    feedText(decoder.decode())
    if (mode === 'pending') {
      throw new TranslationTransportError('翻译 API 未返回响应内容，原文已保留。')
    }
    if (mode === 'json') {
      const text = parseJsonTranslation(rawParts.join(''), key)
      rawParts.length = 0
      if (!text.trim()) {
        throw new TranslationTransportError('翻译 API 未返回译文正文，原文已保留。')
      }
      snapshot(text.trim())
      return text.trim()
    }
    parser!.feed('\n\n')
    if (!done) {
      if (output.trim()) {
        throw new TranslationTransportError('翻译 API 连接提前结束，未采用部分译文。')
      }
      throw new TranslationTransportError('翻译 API 未返回有效译文，原文已保留。')
    }
    if (!output.trim()) {
      throw new TranslationTransportError('翻译 API 未返回译文正文，原文已保留。')
    }
    return output.trim()
  } catch (cause) {
    if (signal.aborted) {
      throw signal.reason
    }
    if (cause instanceof TranslationTransportError) {
      throw cause
    }
    if (cause instanceof TranslationStreamError) {
      throw new TranslationTransportError(cause.message)
    }
    const decoding =
      cause instanceof TypeError && /utf-8|encoded data|encoding/i.test(cause.message)
    const error = new TranslationTransportError(
      decoding
        ? '翻译 API 返回了无效的 UTF-8 数据，原文已保留。'
        : '翻译 API 流读取失败，原文已保留。'
    )
    error.cause = cause
    throw error
  } finally {
    signal.removeEventListener('abort', abort)
    try {
      await (cancellation ?? reader.cancel())
    } catch {
      // Reader cancellation must not mask the primary translation error.
    }
    try {
      reader.releaseLock()
    } catch {
      // The reader may already be released or errored.
    }
  }
}
