// Adapted from Dravion apps/desktop-client/host/deepseek-translation.ts (Apache-2.0).
import { z } from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import type { MainHttpClient } from '../../network/http-client'
import type { TranslationProtocol } from '../../../shared/dravion-tools/chat-translation-contract'
import { createParser } from './eventsource-parser/parse'
import { translationStream } from './translation-stream'

const MAX_EVENT_CHARACTERS = 512_000,
  MAX_RESPONSE_BYTES = 4_000_000,
  MAX_TEXT_CHARACTERS = 32_000
const MAX_OUTPUT_TOKENS = 8_192
const keySchema = lazyZodSchema(() =>
  z
    .string()
    .trim()
    .min(1)
    .max(4096)
    .regex(/^[\x21-\x7e]+$/)
)
const chunkSchema = lazyZodSchema(() =>
  z
    .object({
      model: z.string().optional(),
      choices: z
        .array(
          z
            .object({
              index: z.literal(0),
              finish_reason: z.string().nullable(),
              delta: z
                .object({
                  content: z.string().nullable().optional(),
                  reasoning_content: z.string().nullable().optional(),
                  refusal: z.string().nullable().optional(),
                  tool_calls: z.array(z.unknown()).optional()
                })
                .passthrough()
            })
            .passthrough()
        )
        .max(1)
    })
    .passthrough()
)

export type TranslationProviderConfig = {
  key: string
  baseUrl: string
  model: string
  protocol: TranslationProtocol
  bearer?: boolean
}
type ResolvedTranslationProvider = TranslationProviderConfig & { endpoint: string }
class TranslationTransportError extends Error {}

export function resolveTranslationEndpoint(baseUrl: string, protocol: TranslationProtocol): string {
  let base: URL
  try {
    base = new URL(baseUrl)
  } catch {
    throw new Error('API 基础地址无效。')
  }
  if (base.username || base.password || base.search || base.hash) {
    throw new Error('API 地址不能包含凭据、查询参数或片段。')
  }
  if (
    base.protocol !== 'https:' &&
    !(base.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname))
  ) {
    throw new Error('远程 API 请使用 HTTPS。本机服务可以使用 HTTP。')
  }
  if (/\/(chat\/completions|responses|messages)\/?$/.test(base.pathname)) {
    throw new Error('请填写 API 基础地址。')
  }
  if (
    protocol === 'deepseek' &&
    (base.hostname !== 'api.deepseek.com' || base.protocol !== 'https:' || base.port)
  ) {
    throw new Error('DeepSeek 方式需要官方地址。')
  }
  const path =
    protocol === 'anthropic'
      ? /\/v\d+$/.test(base.pathname.replace(/\/$/, ''))
        ? '/messages'
        : '/v1/messages'
      : protocol === 'responses'
        ? '/responses'
        : '/chat/completions'
  return base.href.replace(/\/$/, '') + path
}

export function resolveTranslationProvider(
  config: TranslationProviderConfig
): ResolvedTranslationProvider {
  if (!keySchema.safeParse(config.key).success) {
    throw new Error('所选翻译 API 缺少有效密钥。')
  }
  return { ...config, endpoint: resolveTranslationEndpoint(config.baseUrl, config.protocol) }
}

function statusError(status: number) {
  const reason =
    status === 401
      ? '翻译 API 返回 HTTP 401，服务端拒绝了当前授权。请检查所选 API 配置中的密钥、接口地址和账号权限。'
      : status === 402
        ? '翻译 API 账号余额不足，请检查所选账号。'
        : status === 403
          ? '翻译 API 账号没有接口权限。'
          : status === 429
            ? '翻译 API 暂时限流，请稍后重试。'
            : `翻译 API 返回 HTTP ${status}，原文已保留。`
  return new TranslationTransportError(reason)
}

export async function translateWithProvider(
  send: MainHttpClient['fetch'],
  config: ResolvedTranslationProvider,
  prompt: string,
  signal: AbortSignal,
  snapshot: (text: string) => void
) {
  signal.throwIfAborted()
  let response: Response
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'text/event-stream'
  }
  if (config.protocol === 'anthropic') {
    headers[config.bearer ? 'Authorization' : 'x-api-key'] = config.bearer
      ? `Bearer ${config.key}`
      : config.key
    headers['anthropic-version'] = '2023-06-01'
  } else {
    headers.Authorization = `Bearer ${config.key}`
  }
  const body =
    config.protocol === 'responses'
      ? {
          model: config.model,
          input: [{ role: 'user', content: prompt }],
          stream: true,
          max_output_tokens: MAX_OUTPUT_TOKENS,
          store: false
        }
      : {
          model: config.model,
          messages: [{ role: 'user', content: prompt }],
          stream: true,
          max_tokens: MAX_OUTPUT_TOKENS,
          ...(config.protocol === 'deepseek'
            ? { thinking: { type: 'disabled' }, tool_choice: 'none' }
            : {})
        }
  try {
    response = await send(config.endpoint, {
      method: 'POST',
      redirect: 'error',
      signal,
      headers,
      body: JSON.stringify(body)
    })
  } catch (cause) {
    if (signal.aborted) {
      throw signal.reason
    }
    const error = new TranslationTransportError('翻译 API 连接失败，请检查网络后重试。')
    error.cause = cause
    throw error
  }
  if (!response.ok) {
    await response.body?.cancel()
    throw statusError(response.status)
  }
  if (
    !response.body ||
    !response.headers.get('content-type')?.toLowerCase().startsWith('text/event-stream')
  ) {
    await response.body?.cancel()
    throw new TranslationTransportError('翻译 API 未返回流式结果。')
  }
  const reader = response.body.getReader(),
    decoder = new TextDecoder('utf-8', { fatal: true })
  let output = '',
    stopped = false,
    done = false,
    bytes = 0,
    cancellation: Promise<void> | undefined
  const stream =
    config.protocol === 'anthropic' || config.protocol === 'responses'
      ? translationStream(config.protocol)
      : undefined
  const abort = () => {
    cancellation ??= reader.cancel(signal.reason)
    void cancellation.catch(() => {})
  }
  signal.addEventListener('abort', abort, { once: true })
  const parser = createParser({
    maxBufferSize: MAX_EVENT_CHARACTERS,
    onError(error) {
      throw new TranslationTransportError(`翻译 API 流格式无效：${error.type}`)
    },
    onEvent({ data }) {
      if (data.length > MAX_EVENT_CHARACTERS) {
        throw new TranslationTransportError('翻译 API 事件超过上限。')
      }
      if (done) {
        throw new TranslationTransportError('翻译 API 结束后返回了额外数据。')
      }
      if (stream) {
        const result = stream.consume(JSON.parse(data))
        if (result.text.length > MAX_TEXT_CHARACTERS) {
          throw new TranslationTransportError('译文超过长度上限，原文已保留。')
        }
        if (result.text !== output) {
          output = result.text
          snapshot(output)
        }
        done = result.done
        stopped = result.done
        return
      }
      if (data === '[DONE]') {
        done = true
        return
      }
      const chunk = chunkSchema.safeParse(JSON.parse(data))
      if (!chunk.success) {
        throw new TranslationTransportError('翻译 API 返回了无效的翻译事件。')
      }
      for (const choice of chunk.data.choices) {
        if (
          stopped ||
          choice.delta.reasoning_content ||
          choice.delta.refusal ||
          choice.delta.tool_calls?.length
        ) {
          throw new TranslationTransportError('翻译 API 返回了非正文内容，未采用这份结果。')
        }
        if (choice.delta.content) {
          output += choice.delta.content
          if (output.length > MAX_TEXT_CHARACTERS) {
            throw new TranslationTransportError('译文超过长度上限，原文已保留。')
          }
          snapshot(output)
        }
        if (choice.finish_reason !== null) {
          if (choice.finish_reason !== 'stop') {
            throw new TranslationTransportError('翻译 API 未完整结束，原文已保留。')
          }
          stopped = true
        }
      }
    }
  })
  try {
    signal.throwIfAborted()
    while (!done) {
      const part = await reader.read()
      signal.throwIfAborted()
      if (part.done) {
        break
      }
      bytes += part.value.byteLength
      if (bytes > MAX_RESPONSE_BYTES) {
        throw new TranslationTransportError('翻译 API 响应超过上限。')
      }
      parser.feed(decoder.decode(part.value, { stream: true }))
    }
    if (!done || !stopped || !output.trim()) {
      throw new TranslationTransportError('翻译 API 连接提前结束，未采用部分译文。')
    }
    return output.trim()
  } catch (cause) {
    if (signal.aborted) {
      throw signal.reason
    }
    if (cause instanceof TranslationTransportError) {
      throw cause
    }
    const error = new TranslationTransportError('翻译 API 流无法读取或格式无效，原文已保留。')
    error.cause = cause
    throw error
  } finally {
    signal.removeEventListener('abort', abort)
    try {
      await (cancellation ?? reader.cancel())
    } finally {
      reader.releaseLock()
    }
  }
}
