import { createServer, type Server } from 'node:http'
import type { Duplex } from 'node:stream'
import type { NetworkSource } from '../../../shared/network/managed-network'
import { loopbackHost } from './network-policy'
import {
  forwardManagedHttp,
  tunnelManagedConnection,
  upgradeManagedWebSocket,
  type NetworkForwarding
} from './network-forwarding'

export const MANAGED_NETWORK_SOURCES = [
  'app',
  'browser',
  'claude',
  'executor'
] as const satisfies NetworkSource[]

export type ManagedNetworkSource = (typeof MANAGED_NETWORK_SOURCES)[number]

export type ManagedListenerKey = ManagedNetworkSource | symbol

export type ListenerOptions = {
  forwarding: NetworkForwarding
  trackSocket: (socket: Duplex) => void
  isClosed: () => boolean
  listeners: Map<ManagedListenerKey, Server>
  endpoints: Map<ManagedListenerKey, string>
}

export async function openManagedProxyListeners(input: ListenerOptions): Promise<void> {
  for (const source of MANAGED_NETWORK_SOURCES) {
    await openManagedProxyListener(input, source)
  }
}

async function openManagedProxyListener(
  input: ListenerOptions,
  source: ManagedNetworkSource,
  key: ManagedListenerKey = source
): Promise<string> {
  const server = createServer((request, response) => {
    void forwardManagedHttp(input.forwarding, source, request, response)
  })
  server.maxConnections = 512
  server.requestTimeout = 30_000
  server.headersTimeout = 15_000
  server.on('connect', (request, socket, head) => {
    void tunnelManagedConnection(input.forwarding, source, request, socket, head)
  })
  server.on('upgrade', (request, socket, head) => {
    void upgradeManagedWebSocket(input.forwarding, source, request, socket, head)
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
  const key = Symbol('executor-download')
  const clients = new Set<Duplex>()
  try {
    const endpoint = await openManagedProxyListener(
      {
        ...input,
        forwarding: { ...input.forwarding, onDownload },
        trackSocket: (socket) => {
          input.trackSocket(socket)
          clients.add(socket)
          socket.once('close', () => clients.delete(socket))
        }
      },
      'executor',
      key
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
      loopbackHost(url.hostname) &&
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
