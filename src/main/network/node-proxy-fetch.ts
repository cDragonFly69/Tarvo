// Per-request proxy-capable fetch for Node update traffic; never changes Node's global dispatcher.

import * as nodeHttp from 'node:http'
import * as nodeHttps from 'node:https'

const NULL_BODY_STATUSES = new Set([101, 204, 205, 304])
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])
const MAX_REDIRECTS = 5

function abortReason(signal: AbortSignal): unknown {
  return signal.reason ?? new DOMException('The operation was aborted.', 'AbortError')
}

function toWebBody(response: nodeHttp.IncomingMessage): ReadableStream<Uint8Array> {
  const iterator: AsyncIterator<Uint8Array> = response[Symbol.asyncIterator]()
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { done, value } = await iterator.next()
        if (done) {
          controller.close()
        } else {
          controller.enqueue(value)
        }
      } catch (error) {
        controller.error(error)
      }
    },
    cancel() {
      response.destroy()
    }
  })
}

function bodyPayload(body: RequestInit['body']): Buffer | string | null {
  if (body === undefined || body === null) {
    return null
  }
  if (typeof body === 'string' || body instanceof URLSearchParams) {
    return typeof body === 'string' ? body : body.toString()
  }
  if (body instanceof ArrayBuffer) {
    return Buffer.from(body)
  }
  if (ArrayBuffer.isView(body)) {
    return Buffer.from(body.buffer, body.byteOffset, body.byteLength)
  }
  throw new TypeError(
    'Proxy fetch supports only string, URLSearchParams and binary request bodies.'
  )
}

function requestOnce(
  url: URL,
  method: string,
  headers: Headers,
  payload: string | Buffer | null,
  signal: AbortSignal | null | undefined,
  proxyEnv: nodeHttp.ProxyEnv
): Promise<Response> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortReason(signal))
      return
    }
    const https = url.protocol === 'https:'
    const agent = https
      ? new nodeHttps.Agent({ proxyEnv, keepAlive: false })
      : new nodeHttp.Agent({ proxyEnv, keepAlive: false })
    const requestHeaders: Record<string, string> = {}
    headers.forEach((value, key) => {
      requestHeaders[key] = value
    })
    if (payload !== null && !headers.has('content-length')) {
      requestHeaders['content-length'] = String(Buffer.byteLength(payload))
    }
    let settled = false
    let activeResponse: nodeHttp.IncomingMessage | undefined
    let abortListener: (() => void) | undefined
    const cleanup = (): void => {
      if (signal && abortListener) {
        signal.removeEventListener('abort', abortListener)
      }
      abortListener = undefined
    }
    const fail = (error: unknown): void => {
      if (settled) {
        return
      }
      settled = true
      cleanup()
      agent.destroy()
      reject(error)
    }
    const request = (https ? nodeHttps.request : nodeHttp.request)(
      url,
      { method, headers: requestHeaders, agent },
      (response) => {
        if (settled) {
          response.destroy()
          return
        }
        activeResponse = response
        const status = response.statusCode ?? 502
        const responseHeaders = new Headers()
        for (const [key, value] of Object.entries(response.headers)) {
          if (value === undefined) {
            continue
          }
          responseHeaders.set(key, Array.isArray(value) ? value.join(', ') : value)
        }
        const bodyless = NULL_BODY_STATUSES.has(status) || method === 'HEAD'
        if (bodyless) {
          response.resume()
        }
        settled = true
        response.once('close', () => {
          cleanup()
          agent.destroy()
        })
        resolve(
          new Response(bodyless ? null : toWebBody(response), {
            status,
            statusText: response.statusMessage ?? '',
            headers: responseHeaders
          })
        )
      }
    )
    if (signal) {
      abortListener = () => {
        const reason = abortReason(signal)
        if (!settled) {
          fail(reason)
          request.destroy()
          return
        }
        const error = reason instanceof Error ? reason : undefined
        activeResponse?.destroy(error)
        request.destroy(error)
      }
      signal.addEventListener('abort', abortListener, { once: true })
    }
    request.on('error', (error) => {
      if (!settled) {
        fail(error)
      } else {
        activeResponse?.destroy()
      }
    })
    try {
      if (payload === null) {
        request.end()
      } else {
        request.end(payload)
      }
    } catch (error) {
      fail(error)
      request.destroy()
    }
  })
}

/** Fetch through the given proxy env using a per-request Node agent (HTTP/HTTPS). */
export async function nodeProxyFetch(
  url: string,
  init: RequestInit | undefined,
  proxyEnv: nodeHttp.ProxyEnv
): Promise<Response> {
  const signal = init?.signal ?? undefined
  if (signal?.aborted) {
    throw abortReason(signal)
  }
  let currentUrl = new URL(url)
  let method = (init?.method ?? 'GET').toUpperCase()
  const headers = new Headers(init?.headers)
  let payload = bodyPayload(init?.body)
  for (let redirects = 0; ; redirects += 1) {
    if (currentUrl.protocol !== 'http:' && currentUrl.protocol !== 'https:') {
      throw new TypeError(`Unsupported URL protocol: ${currentUrl.protocol}`)
    }
    const response = await requestOnce(currentUrl, method, headers, payload, signal, proxyEnv)
    const location = response.headers.get('location')
    const redirectable =
      REDIRECT_STATUSES.has(response.status) && location && init?.redirect !== 'manual'
    if (!redirectable || redirects >= MAX_REDIRECTS) {
      return response
    }
    await response.body?.cancel().catch(() => undefined)
    currentUrl = new URL(location, currentUrl)
    if (
      response.status === 303 ||
      ((response.status === 301 || response.status === 302) && method === 'POST')
    ) {
      method = 'GET'
      payload = null
      headers.delete('content-length')
      headers.delete('content-type')
    }
  }
}
