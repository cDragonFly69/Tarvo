import { connect, isIP, Socket } from 'node:net'
import { request as httpRequest, type IncomingHttpHeaders } from 'node:http'
import { request as httpsRequest } from 'node:https'
import type { Duplex } from 'node:stream'
import { openSocks5Tunnel, parseSocks5ProxyUrl } from '../node-socks5-proxy'
import { loopbackHost, normalizeHost } from './network-policy'

const CONNECT_TIMEOUT_MS = 10_000
const KEEP_ALIVE_DELAY_MS = 30_000
export const DEFAULT_OUTBOUND_IP_FAMILY = 4 as const

export function resolveOutboundIpFamily(host: string): 4 | undefined {
  const normalized = normalizeHost(host)
  // Keep explicit IPv6 literals working while forcing domain names and localhost onto IPv4.
  return isIP(normalized) === 6 ? undefined : DEFAULT_OUTBOUND_IP_FAMILY
}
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
  signal: AbortSignal,
  options?: { timeoutMs?: number }
): Promise<Duplex> {
  const connectTimeoutMs = Math.max(200, options?.timeoutMs ?? CONNECT_TIMEOUT_MS)
  if (!proxy) {
    return new Promise((resolve, reject) => {
      const dialHost = loopbackHost(host) && !isIP(host) ? '127.0.0.1' : host
      const family = resolveOutboundIpFamily(dialHost)
      const socket: Socket = connect({
        host: dialHost,
        port,
        signal,
        ...(family ? { family } : {})
      })
      socket.setNoDelay(true)
      socket.setKeepAlive(true, KEEP_ALIVE_DELAY_MS)
      const timer = setTimeout(
        () => socket.destroy(Object.assign(new Error('connect timeout'), { code: 'ETIMEDOUT' })),
        connectTimeoutMs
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
      AbortSignal.any([signal, AbortSignal.timeout(connectTimeoutMs)])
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
    const proxyHost = normalizeHost(endpoint.hostname)
    const dialProxyHost = loopbackHost(proxyHost) && !isIP(proxyHost) ? '127.0.0.1' : proxyHost
    const family = resolveOutboundIpFamily(dialProxyHost)
    const request = (endpoint.protocol === 'https:' ? httpsRequest : httpRequest)({
      hostname: dialProxyHost,
      port: Number(endpoint.port || (endpoint.protocol === 'https:' ? 443 : 80)),
      method: 'CONNECT',
      path: targetAuthority(host, port),
      headers,
      agent: false,
      signal,
      ...(family ? { family } : {}),
      ...(endpoint.protocol === 'https:' ? { rejectUnauthorized: true } : {})
    })
    const timer = setTimeout(
      () => request.destroy(Object.assign(new Error('proxy timeout'), { code: 'ETIMEDOUT' })),
      connectTimeoutMs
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
