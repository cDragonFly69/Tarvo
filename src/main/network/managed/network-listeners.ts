import { createServer, type Server } from 'node:http'
import type { Duplex } from 'node:stream'
import type { CaptureProxyAuthRegistry } from './capture-proxy-auth'
import { CAPTURE_CHANNELS, type CaptureChannelKey } from './capture-channels'
import {
  forwardManagedHttp,
  tunnelManagedConnection,
  upgradeManagedWebSocket,
  type NetworkForwarding
} from './network-forwarding'
import { localListenerHost } from './network-policy'

export const MANAGED_NETWORK_SOURCES = ['app', 'browser', 'claude', 'executor'] as const
export type ManagedNetworkSource = (typeof MANAGED_NETWORK_SOURCES)[number]

const PROXY_AUTHENTICATE = 'Basic realm="Tavro Network Capture"'
const PROXY_AUTH_REQUIRED_HTTP = `HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: ${PROXY_AUTHENTICATE}\r\nConnection: close\r\n\r\n`

export async function openManagedProxyListeners(input: {
  forwarding: NetworkForwarding
  trackSocket: (socket: Duplex) => void
  isClosed: () => boolean
  auth: CaptureProxyAuthRegistry
  listeners: Map<CaptureChannelKey, Server>
  endpoints: Map<CaptureChannelKey, string>
}): Promise<void> {
  for (const channel of CAPTURE_CHANNELS) {
    const authorized = (header: string | readonly string[] | undefined): boolean =>
      input.auth.isAuthorized(channel.key, header)
    const server = createServer((request, response) => {
      if (!authorized(request.headers['proxy-authorization'])) {
        request.resume()
        response.writeHead(407, {
          'proxy-authenticate': PROXY_AUTHENTICATE,
          'content-length': '0',
          connection: 'close'
        })
        response.end()
        return
      }
      void forwardManagedHttp(input.forwarding, channel, request, response)
    })
    server.maxConnections = 512
    server.requestTimeout = 30_000
    server.headersTimeout = 15_000
    server.on('connect', (request, socket, head) => {
      if (!authorized(request.headers['proxy-authorization'])) {
        socket.end(PROXY_AUTH_REQUIRED_HTTP)
        return
      }
      void tunnelManagedConnection(input.forwarding, channel, request, socket, head)
    })
    server.on('upgrade', (request, socket, head) => {
      if (!authorized(request.headers['proxy-authorization'])) {
        socket.end(PROXY_AUTH_REQUIRED_HTTP)
        return
      }
      void upgradeManagedWebSocket(input.forwarding, channel, request, socket, head)
    })
    server.on('clientError', (_error, socket) => socket.destroy())
    server.on('connection', (socket) => input.trackSocket(socket))
    input.listeners.set(channel.key, server)
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', () => {
        server.off('error', reject)
        resolve()
      })
    })
    const address = server.address()
    if (input.isClosed() || !address || typeof address === 'string') {
      throw new Error('The managed network proxy could not open a local port.')
    }
    input.endpoints.set(channel.key, `http://127.0.0.1:${address.port}`)
  }
}

export function ownsManagedEndpoint(endpoints: Iterable<string>, value: string): boolean {
  try {
    const url = new URL(value)
    return (
      localListenerHost(url.hostname) &&
      [...endpoints].some((endpoint) => new URL(endpoint).port === url.port)
    )
  } catch {
    return false
  }
}

export async function closeManagedProxyServers(servers: Iterable<Server>): Promise<void> {
  await Promise.all(
    [...servers].map(
      (server) =>
        new Promise<void>((resolve, reject) => {
          if (!server.listening) {
            resolve()
            return
          }
          server.close((error) => (error ? reject(error) : resolve()))
        })
    )
  )
}
