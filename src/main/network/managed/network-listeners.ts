import { createServer, type Server } from 'node:http'
import type { Duplex } from 'node:stream'
import type { NetworkSource } from '../../../shared/network/managed-network'
import { CaptureProxyAuthRegistry } from './capture-proxy-auth'
import { CAPTURE_CHANNELS, type CaptureChannel, type CaptureChannelKey } from './capture-channels'
import {
  forwardManagedHttp,
  tunnelManagedConnection,
  upgradeManagedWebSocket,
  type NetworkForwarding
} from './network-forwarding'
import { localListenerHost } from './network-policy'

export const MANAGED_NETWORK_SOURCES = [
  'app',
  'browser',
  'claude',
  'executor'
] as const satisfies NetworkSource[]

export type ManagedNetworkSource = (typeof MANAGED_NETWORK_SOURCES)[number]

export type ManagedListenerKey = CaptureChannelKey | symbol

export type ListenerOptions = {
  forwarding: NetworkForwarding
  trackSocket: (socket: Duplex) => void
  isClosed: () => boolean
  auth?: CaptureProxyAuthRegistry
  listeners: Map<ManagedListenerKey, Server>
  endpoints: Map<ManagedListenerKey, string>
}

const PROXY_AUTHENTICATE = 'Basic realm="Tavro Network Capture"'
const PROXY_AUTH_REQUIRED_HTTP = `HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: ${PROXY_AUTHENTICATE}\r\nConnection: close\r\n\r\n`

export async function openManagedProxyListeners(input: ListenerOptions): Promise<void> {
  for (const channel of CAPTURE_CHANNELS) {
    await openManagedProxyListener(input, channel, channel.key, input.auth)
  }
}

async function openManagedProxyListener(
  input: ListenerOptions,
  channel: CaptureChannel,
  key: ManagedListenerKey = channel.key,
  auth?: CaptureProxyAuthRegistry
): Promise<string> {
  const authorized = (header: string | readonly string[] | undefined): boolean =>
    !auth || auth.isAuthorized(channel.key, header)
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
  input.listeners.set(key, server)
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject)
      resolve()
    })
  })
  const address = server.address()
  if (input.isClosed() || !address || typeof address === 'string') {
    await closeManagedProxyServers([server])
    throw new Error('The managed network proxy could not open a local port.')
  }
  const endpoint = `http://127.0.0.1:${address.port}`
  input.endpoints.set(key, endpoint)
  return endpoint
}

/** Isolate each updater's activity from concurrent downloads on the shared executor route. */
export async function withExecutorDownload<T>(
  input: ListenerOptions,
  onDownload: () => void,
  run: (endpoint: string) => Promise<T>
): Promise<T> {
  return withEphemeralExecutor({ ...input, forwarding: { ...input.forwarding, onDownload } }, run)
}

export function withAccountListener<T>(
  input: ListenerOptions,
  connect: NetworkForwarding['connect'],
  run: (endpoint: string) => Promise<T>,
  resolveRoute?: NetworkForwarding['resolveRoute']
) {
  const auth = new CaptureProxyAuthRegistry()
  auth.reset(['executor'])
  return withEphemeralExecutor(
    {
      ...input,
      forwarding: {
        ...input.forwarding,
        resolveRoute,
        connect,
        httpKeepAlivePool: undefined
      }
    },
    (endpoint) => {
      const url = auth.proxyUrl('executor', endpoint)
      if (!url) {
        throw new Error('Missing account listener credential')
      }
      return run(url)
    },
    auth
  )
}

async function withEphemeralExecutor<T>(
  input: ListenerOptions,
  run: (endpoint: string) => Promise<T>,
  auth?: CaptureProxyAuthRegistry
) {
  const key = Symbol('ephemeral-executor')
  const clients = new Set<Duplex>()
  const channel: CaptureChannel = { key: 'executor', source: 'executor', ephemeral: true }
  try {
    const endpoint = await openManagedProxyListener(
      {
        ...input,
        forwarding: {
          ...input.forwarding,
          httpKeepAlivePool: undefined
        },
        trackSocket: (socket) => {
          input.trackSocket(socket)
          clients.add(socket)
          socket.once('close', () => clients.delete(socket))
        }
      },
      channel,
      key,
      auth
    )
    return await run(endpoint)
  } finally {
    const server = input.listeners.get(key)
    input.listeners.delete(key)
    input.endpoints.delete(key)
    for (const client of clients) {
      client.destroy()
    }
    if (server) {
      await closeManagedProxyServers([server])
    }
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
