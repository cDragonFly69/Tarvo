import { connect, isIP, Socket } from 'node:net'
import { Agent as HttpAgent, request as httpRequest, type IncomingHttpHeaders } from 'node:http'
import { Agent as HttpsAgent, request as httpsRequest } from 'node:https'
import type { Duplex } from 'node:stream'
import { connect as tlsConnect } from 'node:tls'
import {
  openSocks5Tunnel,
  openSocks5TunnelOverSocket,
  parseSocks5ProxyUrl
} from '../node-socks5-proxy'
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
export async function connectNetworkTarget(
  host: string,
  port: number,
  proxy: string | undefined,
  signal: AbortSignal,
  options?: { timeoutMs?: number; upstreamProxy?: string }
): Promise<Socket> {
  const connectTimeoutMs = Math.max(200, options?.timeoutMs ?? CONNECT_TIMEOUT_MS)
  const upstreamProxy = options?.upstreamProxy?.trim() || undefined
  const effectiveProxy = proxy?.trim() || upstreamProxy
  if (!effectiveProxy) {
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
  const endpoint = new URL(effectiveProxy)
  const socks = parseSocks5ProxyUrl(effectiveProxy)
  const hasChain = Boolean(proxy?.trim() && upstreamProxy && upstreamProxy !== effectiveProxy)
  let agent: HttpAgent | false = false
  if (hasChain && upstreamProxy) {
    const hop2Host = normalizeHost(endpoint.hostname)
    const hop2Port = Number(
      endpoint.port || (socks ? 1080 : endpoint.protocol === 'https:' ? 443 : 80)
    )
    const tunnelSocket = await connectNetworkTarget(hop2Host, hop2Port, upstreamProxy, signal, {
      timeoutMs: connectTimeoutMs
    })
    if (socks) {
      return openSocks5TunnelOverSocket(
        tunnelSocket,
        socks,
        host,
        port,
        AbortSignal.any([signal, AbortSignal.timeout(connectTimeoutMs)])
      )
    }
    if (!['http:', 'https:'].includes(endpoint.protocol)) {
      tunnelSocket.destroy()
      throw new Error('Unsupported proxy protocol')
    }
    agent =
      endpoint.protocol === 'https:'
        ? new HttpsAgent({ keepAlive: false })
        : new HttpAgent({ keepAlive: false })
    agent.createConnection = () =>
      endpoint.protocol === 'https:'
        ? tlsConnect({ socket: tunnelSocket, servername: hop2Host, rejectUnauthorized: true })
        : tunnelSocket
  }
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
      agent,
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
