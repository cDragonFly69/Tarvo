// Bounded Images response adapted from OpenMausBot/server/image-generation.ts (Apache-2.0).
import { z } from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import { MAX_STUDIO_IMAGE_BYTES } from '../../../shared/dravion-tools/image-studio-contract'
import type { ImageApiProfile } from '../../../shared/dravion-tools/image-api-contract'
import type { MainHttpClient } from '../../network/http-client'
import type { ImageRunResult } from './codex-image-run'
import { studioImageMime } from './studio-image'

const RESPONSE_LIMIT = Math.ceil(MAX_STUDIO_IMAGE_BYTES / 3) * 4 + 64 * 1024
const REQUEST_TIMEOUT = 5 * 60_000
const responseSchema = lazyZodSchema(() =>
  z.object({ data: z.array(z.object({ b64_json: z.string().min(1) })).length(1) })
)
export type ImageApiConfig = Pick<ImageApiProfile, 'name' | 'model' | 'format' | 'baseUrl'> & {
  key: string
}
class ImageResponseError extends Error {}

export function imageApiEndpoint(baseUrl: string): string {
  let url: URL
  try {
    url = new URL(baseUrl)
  } catch {
    throw new Error('生图 API 基础地址无效。')
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new Error('API 地址不能包含凭据、查询参数或片段。')
  }
  if (
    url.protocol !== 'https:' &&
    !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
  ) {
    throw new Error('远程 API 请使用 HTTPS。本机服务可以使用 HTTP。')
  }
  if (/\/(images\/generations|responses|chat\/completions|messages)\/?$/.test(url.pathname)) {
    throw new Error('请填写 API 基础地址，不要包含具体接口路径。')
  }
  return `${url.href.replace(/\/$/, '')}/images/generations`
}

async function boundedImageResponse(response: Response, signal: AbortSignal): Promise<string> {
  if (Number(response.headers.get('content-length')) > RESPONSE_LIMIT) {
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
      if (bytes > RESPONSE_LIMIT) {
        throw new ImageResponseError('生图 API 响应超过大小上限。')
      }
      chunks.push(part.value)
    }
    return Buffer.concat(chunks).toString('utf8')
  } finally {
    try {
      await reader.cancel()
    } finally {
      reader.releaseLock()
    }
  }
}

export async function runApiStudioImage(
  send: MainHttpClient['fetch'],
  config: ImageApiConfig,
  prompt: string,
  cancellation: AbortSignal
): Promise<ImageRunResult> {
  const endpoint = imageApiEndpoint(config.baseUrl)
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
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.key}` },
      body: JSON.stringify({
        model: config.model,
        prompt,
        n: 1,
        ...(config.format === 'openai-compatible' ? { response_format: 'b64_json' } : {})
      })
    })
    if (!response.ok) {
      await response.body?.cancel()
      return {
        state: response.status >= 500 ? 'unconfirmed' : 'failed',
        detail:
          response.status === 401 || response.status === 403
            ? `生图 API 授权失败（HTTP ${response.status}），请检查密钥与生图权限。`
            : `生图 API 返回 HTTP ${response.status}，已停止，未自动重试。`
      }
    }
    const text = await boundedImageResponse(response, signal)
    signal.throwIfAborted()
    let data: z.infer<typeof responseSchema>
    try {
      data = responseSchema.parse(JSON.parse(text))
    } catch {
      throw new ImageResponseError('接口未返回单张 base64 图片，请使用支持 Images API 的模型。')
    }
    const encoded = data.data[0].b64_json
    if (encoded.length > Math.ceil(MAX_STUDIO_IMAGE_BYTES / 3) * 4 || encoded.length % 4 !== 0) {
      throw new ImageResponseError('生图 API 返回了无效的 base64 图片。')
    }
    const bytes = Buffer.from(encoded, 'base64')
    if (bytes.toString('base64') !== encoded) {
      throw new ImageResponseError('生图 API 返回了无效的 base64 图片。')
    }
    let mime: ReturnType<typeof studioImageMime>
    try {
      mime = studioImageMime(bytes)
    } catch {
      throw new ImageResponseError('图片格式、大小或像素尺寸校验失败。')
    }
    return { state: 'completed', mime, bytes }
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
