import { connect, isIP, Socket } from 'node:net'
import { request as httpRequest, type IncomingHttpHeaders } from 'node:http'
import { request as httpsRequest } from 'node:https'
import type { Duplex } from 'node:stream'
import { openSocks5Tunnel, parseSocks5ProxyUrl } from '../node-socks5-proxy'
import { loopbackHost, normalizeHost } from './network-policy'

const CONNECT_TIMEOUT_MS = 10_000
const KEEP_ALIVE_DELAY_MS = 30_000
export const MANAGED_HOP_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade'
])

export function targetAuthority(host: string, port: number) {
  return `${host.includes(':') ? `[${host}]` : host}:${port}`
}

export function enableLowLatencySocket(stream: Duplex): void {
  if (stream instanceof Socket) {
    stream.setNoDelay(true)
  }
}

export function withUnbufferedSseHeaders(
  sourceHeaders: IncomingHttpHeaders,
  reply: Record<string, string | string[] | undefined>
): Record<string, string | string[] | undefined> {
  const contentType = sourceHeaders['content-type']
  if (
    typeof contentType === 'string' &&
    contentType.toLowerCase().includes('text/event-stream') &&
    reply['x-accel-buffering'] === undefined
  ) {
    reply['x-accel-buffering'] = 'no'
  }
  return reply
}

/** HTTP CONNECT transports TLS bytes without decrypting them. No upstream failure retries direct. */
export function connectNetworkTarget(
  host: string,
  port: number,
  proxy: string | undefined,
  signal: AbortSignal
): Promise<Duplex> {
  if (!proxy) {
    return new Promise((resolve, reject) => {
      const socket: Socket = connect({
        host: loopbackHost(host) && !isIP(host) ? '127.0.0.1' : host,
        port,
        signal
      })
      socket.setNoDelay(true)
      socket.setKeepAlive(true, KEEP_ALIVE_DELAY_MS)
      const timer = setTimeout(
        () => socket.destroy(Object.assign(new Error('connect timeout'), { code: 'ETIMEDOUT' })),
        CONNECT_TIMEOUT_MS
      )
      socket.once('error', (error) => {
        clearTimeout(timer)
        reject(error)
      })
      socket.once('connect', () => {
        clearTimeout(timer)
        resolve(socket)
      })
    })
  }
  const endpoint = new URL(proxy)
  const socks = parseSocks5ProxyUrl(proxy)
  if (socks) {
    return openSocks5Tunnel(
      socks,
      host,
      port,
      AbortSignal.any([signal, AbortSignal.timeout(CONNECT_TIMEOUT_MS)])
    )
  }
  if (!['http:', 'https:'].includes(endpoint.protocol)) {
    throw new Error('Unsupported proxy protocol')
  }
  return new Promise((resolve, reject) => {
    const headers: Record<string, string> = { host: targetAuthority(host, port) }
    if (endpoint.username || endpoint.password) {
      const credentials = Buffer.from(
        `${decodeURIComponent(endpoint.username)}:${decodeURIComponent(endpoint.password)}`
      ).toString('base64')
      headers['proxy-authorization'] = `Basic ${credentials}`
    }
    const request = (endpoint.protocol === 'https:' ? httpsRequest : httpRequest)({
      hostname: normalizeHost(endpoint.hostname),
      port: Number(endpoint.port || (endpoint.protocol === 'https:' ? 443 : 80)),
      method: 'CONNECT',
      path: targetAuthority(host, port),
      headers,
      agent: false,
      signal,
      ...(endpoint.protocol === 'https:' ? { rejectUnauthorized: true } : {})
    })
    const timer = setTimeout(
      () => request.destroy(Object.assign(new Error('proxy timeout'), { code: 'ETIMEDOUT' })),
      CONNECT_TIMEOUT_MS
    )
    request.once('error', (error) => {
      clearTimeout(timer)
      reject(error)
    })
    request.once('connect', (response, socket, head) => {
      clearTimeout(timer)
      if (response.statusCode !== 200) {
        socket.destroy()
        reject(
          Object.assign(new Error('proxy rejected'), {
            code: `PROXY_HTTP_${response.statusCode ?? 0}`
          })
        )
        return
      }
      if (head.length) {
        socket.unshift(head)
      }
      socket.setNoDelay(true)
      socket.setKeepAlive(true, KEEP_ALIVE_DELAY_MS)
      resolve(socket)
    })
    request.end()
  })
}
