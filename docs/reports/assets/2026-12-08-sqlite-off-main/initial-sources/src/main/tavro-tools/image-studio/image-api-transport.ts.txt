// Bounded Images response adapted from OpenMausBot/server/image-generation.ts (Apache-2.0).
import { z } from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import { MAX_STUDIO_IMAGE_BYTES } from '../../../shared/tavro-tools/image-studio-contract'
import type { MainHttpClient } from '../../network/http-client'
import type { ImageRunResult } from './codex-image-run'
import {
  buildImageApiRequest,
  extractChatImageFromJson,
  extractGeminiImageFromJson,
  imageApiEndpoint,
  type ImageApiConfig,
  type ImageGenerationOptions
} from './image-api-protocol'
import { studioImageMime } from './studio-image'

export { imageApiEndpoint, type ImageApiConfig, type ImageGenerationOptions }

const RESPONSE_LIMIT = Math.ceil(MAX_STUDIO_IMAGE_BYTES / 3) * 4 + 256 * 1024
const REQUEST_TIMEOUT = 5 * 60_000
const openaiImageResponseSchema = lazyZodSchema(() =>
  z.object({
    data: z
      .array(
        z.object({
          b64_json: z.string().min(1).optional(),
          url: z.string().url().optional()
        })
      )
      .length(1)
  })
)

class ImageResponseError extends Error {}

async function boundedBytes(
  response: Response,
  signal: AbortSignal,
  limit: number
): Promise<Buffer> {
  if (Number(response.headers.get('content-length')) > limit) {
    await response.body?.cancel()
    throw new ImageResponseError('生图 API 响应超过大小上限。')
  }
  const reader = response.body?.getReader()
  if (!reader) {
    throw new ImageResponseError('生图 API 没有返回图片数据。')
  }
  const chunks: Uint8Array[] = []
  let bytes = 0
  try {
    for (;;) {
      signal.throwIfAborted()
      const part = await reader.read()
      if (part.done) {
        break
      }
      bytes += part.value.byteLength
      if (bytes > limit) {
        throw new ImageResponseError('生图 API 响应超过大小上限。')
      }
      chunks.push(part.value)
    }
    return Buffer.concat(chunks)
  } finally {
    try {
      await reader.cancel()
    } finally {
      reader.releaseLock()
    }
  }
}

function decodeBase64Image(encoded: string): Extract<ImageRunResult, { state: 'completed' }> {
  const cleaned = encoded.replace(/\s+/g, '')
  if (
    !cleaned ||
    cleaned.length > Math.ceil(MAX_STUDIO_IMAGE_BYTES / 3) * 4 ||
    cleaned.length % 4 !== 0
  ) {
    throw new ImageResponseError('生图 API 返回了无效的 base64 图片。')
  }
  const bytes = Buffer.from(cleaned, 'base64')
  if (bytes.toString('base64') !== cleaned) {
    throw new ImageResponseError('生图 API 返回了无效的 base64 图片。')
  }
  let mime: ReturnType<typeof studioImageMime>
  try {
    mime = studioImageMime(bytes)
  } catch {
    throw new ImageResponseError('图片格式、大小或像素尺寸校验失败。')
  }
  return { state: 'completed', mime, bytes }
}

function isSafeRemoteDownloadUrl(parsed: URL): boolean {
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
    return false
  }
  const host = parsed.hostname.toLowerCase()
  if (
    host === 'localhost' ||
    host.endsWith('.local') ||
    host === '[::1]' ||
    host.startsWith('127.') ||
    host.startsWith('10.') ||
    host.startsWith('169.254.') ||
    host.startsWith('192.168.') ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    host.startsWith('0.')
  ) {
    return false
  }
  return true
}

async function downloadImageUrl(
  send: MainHttpClient['fetch'],
  imageUrl: string,
  signal: AbortSignal
): Promise<Extract<ImageRunResult, { state: 'completed' }>> {
  let parsed: URL
  try {
    parsed = new URL(imageUrl)
  } catch {
    throw new ImageResponseError('接口返回的图片链接无效。')
  }
  if (!isSafeRemoteDownloadUrl(parsed)) {
    throw new ImageResponseError('拒绝下载非公网 HTTPS 图片链接。')
  }
  const response = await send(parsed.href, { method: 'GET', redirect: 'error', signal })
  if (!response.ok) {
    await response.body?.cancel()
    throw new ImageResponseError(`下载生成图片失败（HTTP ${response.status}）。`)
  }
  const bytes = await boundedBytes(response, signal, MAX_STUDIO_IMAGE_BYTES)
  let mime: ReturnType<typeof studioImageMime>
  try {
    mime = studioImageMime(bytes)
  } catch {
    throw new ImageResponseError('下载的图片格式、大小或像素尺寸校验失败。')
  }
  return { state: 'completed', mime, bytes }
}

export async function runApiStudioImage(
  send: MainHttpClient['fetch'],
  config: ImageApiConfig,
  prompt: string,
  cancellation: AbortSignal,
  options?: ImageGenerationOptions
): Promise<ImageRunResult> {
  const { endpoint, headers, body } = buildImageApiRequest(config, prompt, options)
  if (!/^[\x21-\x7e]{1,4096}$/.test(config.key)) {
    throw new Error('生图 API 密钥无效。')
  }
  if (cancellation.aborted) {
    return { state: 'cancelled' }
  }
  const signal = AbortSignal.any([cancellation, AbortSignal.timeout(REQUEST_TIMEOUT)])
  try {
    const response = await send(endpoint, {
      method: 'POST',
      redirect: 'error',
      signal,
      headers,
      body
    })
    if (!response.ok) {
      await response.body?.cancel()
      return {
        state: response.status >= 500 ? 'unconfirmed' : 'failed',
        detail:
          response.status === 401 || response.status === 403
            ? `生图 API 授权失败（HTTP ${response.status}），请检查密钥与生图权限。`
            : response.status === 429
              ? '生图 API 触发限流或额度不足（HTTP 429）。'
              : `生图 API 返回 HTTP ${response.status}，已停止，未自动重试。`
      }
    }
    const text = (await boundedBytes(response, signal, RESPONSE_LIMIT)).toString('utf8')
    signal.throwIfAborted()
    let parsedJson: unknown
    try {
      parsedJson = JSON.parse(text)
    } catch {
      throw new ImageResponseError('生图 API 返回了非 JSON 响应。')
    }

    if (config.format === 'gemini-generate' || config.format === 'gemini-imagen') {
      const b64 = extractGeminiImageFromJson(parsedJson)
      if (!b64) {
        throw new ImageResponseError('Gemini 接口未返回图片数据，请确认所选模型支持生图。')
      }
      return decodeBase64Image(b64)
    }

    if (config.format === 'openai-chat-image') {
      const found = extractChatImageFromJson(parsedJson)
      if (!found) {
        throw new ImageResponseError('对话生图接口未返回图片内容，请确认模型支持出图。')
      }
      if (found.b64) {
        return decodeBase64Image(found.b64)
      }
      if (found.url) {
        return await downloadImageUrl(send, found.url, signal)
      }
    }

    let data: z.infer<typeof openaiImageResponseSchema>
    try {
      data = openaiImageResponseSchema.parse(parsedJson)
    } catch {
      const fallbackB64 = extractGeminiImageFromJson(parsedJson)
      if (fallbackB64) {
        return decodeBase64Image(fallbackB64)
      }
      const fallbackChat = extractChatImageFromJson(parsedJson)
      if (fallbackChat?.b64) {
        return decodeBase64Image(fallbackChat.b64)
      }
      if (fallbackChat?.url) {
        return await downloadImageUrl(send, fallbackChat.url, signal)
      }
      throw new ImageResponseError('接口未返回单张 base64 图片，请使用支持 Images API 的模型。')
    }
    const first = data.data[0]!
    if (first.b64_json) {
      return decodeBase64Image(first.b64_json)
    }
    if (first.url && config.format !== 'gpt-image') {
      return await downloadImageUrl(send, first.url, signal)
    }
    throw new ImageResponseError('接口未返回图片内容（缺少 b64_json）。')
  } catch (cause) {
    return {
      state: 'unconfirmed',
      detail:
        cause instanceof ImageResponseError
          ? `${cause.message} 请求可能已执行，未自动重发。`
          : cancellation.aborted
            ? '已停止等待，远端请求可能仍在执行。未自动重发。'
            : '未收到可确认的生图结果，请检查接口与网络。请求可能已执行，未自动重发。'
    }
  }
}
