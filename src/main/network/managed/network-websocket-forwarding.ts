import type { IncomingMessage } from 'node:http'
import type { Duplex } from 'node:stream'
import type { CaptureChannel } from './capture-channels'
import { shouldBlockManagedConnection } from './claude-telemetry-blocklist'
import { targetAuthority } from './network-transport'
import { TavroShieldBlockedError } from '../../security/shield/shield-types'
import {
  wireBidirectionalStream,
  type ManagedConnection,
  type NetworkForwarding
} from './network-forwarding'

export function abortSocketConnection(
  owner: NetworkForwarding,
  active: ManagedConnection | undefined,
  client: Duplex,
  error: unknown,
  badGatewayResponse?: string
): void {
  if (active) {
    owner.finish(active, error)
    active.upstream?.destroy()
  }
  if (badGatewayResponse && !client.destroyed) {
    client.end(badGatewayResponse)
  } else if (!badGatewayResponse) {
    client.destroy()
  }
}

export async function upgradeManagedWebSocket(
  owner: NetworkForwarding,
  channel: CaptureChannel,
  request: IncomingMessage,
  client: Duplex,
  head: Buffer
) {
  let active: ManagedConnection | undefined
  const onEarlyClientError = (error: unknown) => abortSocketConnection(owner, active, client, error)
  client.on('error', onEarlyClientError)
  try {
    const target = new URL(request.url ?? '')
    if (!['http:', 'ws:'].includes(target.protocol) || target.username || target.password) {
      throw new Error('Invalid WebSocket target.')
    }
    active = owner.begin(channel, target.hostname, Number(target.port || 80), 'WebSocket', client)
    active.method = request.method
    if (shouldBlockManagedConnection(active.entry, owner.blockClaudeTelemetry)) {
      client.end('HTTP/1.1 403 Forbidden\r\n\r\n')
      owner.finish(active)
      return
    }
    const connection = active,
      upstream = await owner.connect(connection),
      entry = connection.entry
    const headers = Object.entries(request.headers)
      .filter(([name]) => !['proxy-authorization', 'proxy-connection', 'host'].includes(name))
      .flatMap(([name, value]) =>
        (Array.isArray(value) ? value : [value]).map((item) => `${name}: ${item ?? ''}`)
      )
    headers.push(`host: ${targetAuthority(entry.host, Number(entry.port))}`)
    const prefix = Buffer.from(
      `${request.method} ${target.pathname}${target.search} HTTP/1.1\r\n${headers.join('\r\n')}\r\n\r\n`
    )
    entry.bytesSent += prefix.length + head.length
    upstream.write(prefix)
    if (head.length) {
      upstream.write(head)
    }
    wireBidirectionalStream(owner, connection, upstream, onEarlyClientError, false, true)
  } catch (error) {
    const statusLine =
      error instanceof TavroShieldBlockedError
        ? 'HTTP/1.1 503 Service Unavailable\r\n\r\n'
        : 'HTTP/1.1 502 Bad Gateway\r\n\r\n'
    abortSocketConnection(owner, active, client, error, statusLine)
  }
}
