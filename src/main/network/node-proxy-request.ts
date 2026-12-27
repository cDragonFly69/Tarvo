// Sends one Node HTTP(S) request over a chosen agent and turns the response body into a web stream.

import { isIP, type Socket } from 'node:net'
import * as nodeHttp from 'node:http'
import * as nodeHttps from 'node:https'
import * as tls from 'node:tls'

const NULL_BODY_STATUSES = new Set([101, 204, 205, 304])

export function abortReason(signal: AbortSignal): unknown {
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

export function bodyPayload(body: RequestInit['body']): Buffer | string | null {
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

export function sendRequest(
  url: URL,
  method: string,
  headers: Headers,
  payload: string | Buffer | null,
  signal: AbortSignal | null | undefined,
  agent: nodeHttp.Agent,
  destroySocket?: () => void,
  family?: 4 | 6
): Promise<Response> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      agent.destroy()
      destroySocket?.()
      reject(abortReason(signal))
      return
    }
    const https = url.protocol === 'https:'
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
      destroySocket?.()
      reject(error)
    }
    const hostLiteral = url.hostname.replace(/^\[|\]$/g, '')
    const effectiveFamily = family && isIP(hostLiteral) !== 6 ? family : undefined
    const request = (https ? nodeHttps.request : nodeHttp.request)(
      url,
      {
        method,
        headers: requestHeaders,
        agent,
        ...(effectiveFamily ? { family: effectiveFamily } : {})
      },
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
          destroySocket?.()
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

export function connectTlsOverSocket(
  socket: Socket,
  host: string,
  signal?: AbortSignal
): Promise<tls.TLSSocket> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      socket.destroy()
      reject(abortReason(signal))
      return
    }
    if (socket.destroyed) {
      reject(new Error('TLS connection closed before handshake completed.'))
      return
    }
    const tlsSocket = tls.connect({
      socket,
      ...(isIP(host) ? {} : { servername: host })
    })
    let settled = false
    const cleanup = (): void => {
      signal?.removeEventListener('abort', onAbort)
      tlsSocket.off('secureConnect', onSecure)
      tlsSocket.off('error', onError)
      tlsSocket.off('close', onClose)
      socket.off('close', onClose)
    }
    const onAbort = (): void => {
      if (settled) {
        return
      }
      settled = true
      cleanup()
      const reason = abortReason(signal!)
      tlsSocket.destroy(reason instanceof Error ? reason : undefined)
      reject(reason)
    }
    const onSecure = (): void => {
      if (settled) {
        return
      }
      settled = true
      cleanup()
      resolve(tlsSocket)
    }
    const onError = (error: Error): void => {
      if (settled) {
        return
      }
      settled = true
      cleanup()
      reject(error)
    }
    const onClose = (): void => {
      if (settled) {
        return
      }
      settled = true
      cleanup()
      reject(new Error('TLS connection closed before handshake completed.'))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
    tlsSocket.once('secureConnect', onSecure)
    tlsSocket.once('error', onError)
    tlsSocket.once('close', onClose)
    socket.once('close', onClose)
  })
}
