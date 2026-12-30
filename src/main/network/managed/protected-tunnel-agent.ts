import { Agent as HttpAgent } from 'node:http'
import { Agent as HttpsAgent } from 'node:https'
import type { Socket } from 'node:net'
import { connectTlsOverSocket } from '../node-proxy-request'
import { isManagedNetworkProtectionActive, protectedProxyEndpoint } from './network-desktop'
import { loopbackHost, normalizeHost } from './network-policy'
import { connectNetworkTarget } from './network-transport'

const OPEN_TIMEOUT_MS = 15_000

/** Picks the address to dial for a host, using only lookups that travel through `endpoint`. */
export type TunnelAddressResolver = (
  host: string,
  endpoint: string,
  signal: AbortSignal
) => Promise<string>

async function openTunnel(target: URL, resolveAddress?: TunnelAddressResolver): Promise<Socket> {
  const endpoint = protectedProxyEndpoint('app')
  if (!endpoint) {
    throw new Error('The managed network proxy is unavailable.')
  }
  const secure = target.protocol === 'https:' || target.protocol === 'wss:'
  const host = normalizeHost(target.hostname)
  const opening = new AbortController()
  const timer = setTimeout(
    () => opening.abort(new Error('Proxy tunnel timed out.')),
    OPEN_TIMEOUT_MS
  )
  try {
    const address = resolveAddress ? await resolveAddress(host, endpoint, opening.signal) : host
    const port = Number(target.port || (secure ? 443 : 80))
    const socket = await connectNetworkTarget(address, port, endpoint, opening.signal)
    return secure ? await connectTlsOverSocket(socket, host, opening.signal) : socket
  } finally {
    clearTimeout(timer)
  }
}

/**
 * The agent for a request that cannot use the process-wide proxy (`ws`, `agent: false`).
 * Undefined without strict protection; the request fails, never dials directly, when the proxy is down.
 */
export function protectedTunnelAgent(
  target: URL,
  resolveAddress?: TunnelAddressResolver
): HttpAgent | undefined {
  if (loopbackHost(target.hostname) || !isManagedNetworkProtectionActive()) {
    return undefined
  }
  const secure = target.protocol === 'https:' || target.protocol === 'wss:'
  const agent = secure ? new HttpsAgent({ keepAlive: false }) : new HttpAgent({ keepAlive: false })
  agent.createConnection = (_options, callback) => {
    openTunnel(target, resolveAddress).then(
      (socket) => callback?.(null, socket),
      (error: Error) => callback?.(error, undefined!)
    )
    return undefined
  }
  return agent
}
