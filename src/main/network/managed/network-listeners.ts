import { createServer, type Server } from 'node:http'
import type { Duplex } from 'node:stream'
import { CAPTURE_CHANNELS, type CaptureChannelKey } from './capture-channels'
import {
  forwardManagedHttp,
  tunnelManagedConnection,
  upgradeManagedWebSocket,
  type NetworkForwarding
} from './network-forwarding'

export const MANAGED_NETWORK_SOURCES = ['app', 'browser', 'claude', 'executor'] as const
export type ManagedNetworkSource = (typeof MANAGED_NETWORK_SOURCES)[number]

export async function openManagedProxyListeners(input: {
  forwarding: NetworkForwarding
  trackSocket: (socket: Duplex) => void
  isClosed: () => boolean
  listeners: Map<CaptureChannelKey, Server>
  endpoints: Map<CaptureChannelKey, string>
}): Promise<void> {
  for (const channel of CAPTURE_CHANNELS) {
    const server = createServer((request, response) => {
      void forwardManagedHttp(input.forwarding, channel, request, response)
    })
    server.maxConnections = 512
    server.requestTimeout = 30_000
    server.headersTimeout = 15_000
    server.on('connect', (request, socket, head) => {
      void tunnelManagedConnection(input.forwarding, channel, request, socket, head)
    })
    server.on('upgrade', (request, socket, head) => {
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

import { loopbackHost } from './network-policy'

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
