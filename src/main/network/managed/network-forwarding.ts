import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Duplex } from 'node:stream'
import type { CaptureChannel } from './capture-channels'
import type { TrackedNetworkEntry } from './network-monitor'
import {
  enableLowLatencySocket,
  MANAGED_HOP_HEADERS,
  targetAuthority,
  withUnbufferedSseHeaders
} from './network-transport'
import {
  openManagedHttpRequest,
  resolveManagedHttpPoolTarget,
  type ManagedHttpKeepAlivePool
} from './network-http-keepalive-pool'
import { shouldBlockManagedConnection } from './claude-telemetry-blocklist'
import {
  createFirstByteStallTimer,
  createVerifiedHttpFirstByteTimer
} from './claude-proxy-liveness-probe'
import { TavroShieldBlockedError } from '../../security/shield/shield-types'
import { abortSocketConnection } from './network-websocket-forwarding'

export type ResolvedManagedConnectionRoute = {
  route: 'direct' | 'proxy'
  proxy?: string
  upstreamProxy?: string
  proxyEndpoint?: string
}

export type ManagedConnection = {
  entry: TrackedNetworkEntry
  client: Duplex
  upstream?: Duplex
  abort: AbortController
  method?: string
  resolvedRoute?: ResolvedManagedConnectionRoute
  /** Epoch ms when the remote endpoint returned its first byte or HTTP response headers. */
  firstResponseAt?: number
  /** Epoch ms of the newest bytes from the remote endpoint. */
  lastResponseAt?: number
  countBytes?: () => void
  detach?: () => void
}

export type NetworkForwarding = {
  onDownload?: () => void
  begin: (
    channel: CaptureChannel,
    host: string,
    port: number,
    protocol: string,
    client: Duplex
  ) => ManagedConnection
  resolveRoute?: (connection: ManagedConnection) => Promise<ResolvedManagedConnectionRoute>
  connect: (connection: ManagedConnection) => Promise<Duplex>
  finish: (connection: ManagedConnection, error?: unknown) => void
  onTraffic?: (connection: ManagedConnection) => void
  /** When true (default), Claude telemetry and Sentry domains are blackholed with 403 before dialing upstream. */
  blockClaudeTelemetry?: () => boolean
  /** Optional first-byte stall timeout (ms) after client writes on a fresh tunnel before any upstream byte arrives. */
  firstByteStallTimeoutMs?: (connection: ManagedConnection) => number | undefined
  /** Optional local proxy liveness check before treating a slow plain-HTTP response as a proxy stall. */
  verifyProxyResponsiveOnHttpStall?: (connection: ManagedConnection) => Promise<boolean>
  /** Invoked when a protected connection stalls without returning a first byte from the upstream proxy. */
  onFirstByteStall?: (connection: ManagedConnection) => void
  /** Optional route-scoped Keep-Alive pool for plain HTTP forwarding; cleared on route changes. */
  httpKeepAlivePool?: ManagedHttpKeepAlivePool
}

export function wireBidirectionalStream(
  owner: NetworkForwarding,
  connection: ManagedConnection,
  upstream: Duplex,
  onEarlyClientError: (error: unknown) => void,
  notifyDownload: boolean,
  clientAlreadyWrote = false
): void {
  const { client, entry } = connection
  enableLowLatencySocket(client)
  enableLowLatencySocket(upstream)
  const firstByte = createFirstByteStallTimer(
    () => owner.firstByteStallTimeoutMs?.(connection),
    () => connection.firstResponseAt !== undefined,
    (stallError) => {
      finish(stallError)
      owner.onFirstByteStall?.(connection)
    }
  )
  const finish = (error?: unknown) => {
    firstByte.clear()
    owner.finish(connection, error)
    client.destroy()
    upstream.destroy()
  }
  client.off('error', onEarlyClientError)
  client.on('error', finish)
  upstream.on('error', finish)
  client.once('close', () => finish())
  upstream.once('close', () => finish())
  client.on('data', (chunk) => {
    entry.bytesSent += chunk.length
    firstByte.arm()
    owner.onTraffic?.(connection)
  })
  upstream.on('data', (chunk) => {
    firstByte.clear()
    connection.lastResponseAt = Date.now()
    connection.firstResponseAt ??= connection.lastResponseAt
    entry.bytesReceived += chunk.length
    if (notifyDownload) {
      owner.onDownload?.()
    }
    owner.onTraffic?.(connection)
  })
  if (clientAlreadyWrote) {
    firstByte.arm()
  }
  client.pipe(upstream)
  upstream.pipe(client)
}

export async function tunnelManagedConnection(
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
    const target = /^(\[[a-fA-F0-9:.]+\]|[^:\s\\/@?#]+):(\d+)$/.exec(request.url ?? '')
    if (!target) {
      throw new Error('Invalid connection target.')
    }
    active = owner.begin(channel, target[1]!, Number(target[2]), 'CONNECT', client)
    active.method = request.method || 'CONNECT'
    if (shouldBlockManagedConnection(active.entry, owner.blockClaudeTelemetry)) {
      client.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')
      owner.finish(active)
      return
    }
    const connection = active,
      upstream = await owner.connect(connection),
      entry = connection.entry
    client.write('HTTP/1.1 200 Connection Established\r\n\r\n')
    if (head.length) {
      entry.bytesSent += head.length
      upstream.write(head)
    }
    wireBidirectionalStream(owner, connection, upstream, onEarlyClientError, true, head.length > 0)
  } catch (error) {
    abortSocketConnection(
      owner,
      active,
      client,
      error,
      error instanceof TavroShieldBlockedError
        ? 'HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n'
        : 'HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n'
    )
  }
}

export async function forwardManagedHttp(
  owner: NetworkForwarding,
  channel: CaptureChannel,
  request: IncomingMessage,
  response: ServerResponse
) {
  let active: ManagedConnection | undefined
  const failResponse = (statusCode = 502) =>
    response.headersSent ? response.destroy() : void response.writeHead(statusCode).end()
  try {
    const target = new URL(request.url ?? '')
    if (target.protocol !== 'http:' || target.username || target.password) {
      throw new Error('Invalid HTTP target.')
    }
    active = owner.begin(
      channel,
      target.hostname,
      Number(target.port || 80),
      'HTTP',
      request.socket
    )
    active.method = request.method
    if (shouldBlockManagedConnection(active.entry, owner.blockClaudeTelemetry)) {
      response.writeHead(403).end()
      owner.finish(active)
      return
    }
    const { entry } = active
    const connection = active
    const connectionTokens = (request.headers.connection ?? '')
      .toLowerCase()
      .split(',')
      .map((name) => name.trim())
    const remove = new Set([...MANAGED_HOP_HEADERS, ...connectionTokens])
    const headers = Object.fromEntries(
      Object.entries(request.headers).filter(([name]) => !remove.has(name))
    )
    headers.host = targetAuthority(entry.host, Number(entry.port))
    request.socket.setNoDelay(true)
    const resolvedRoute = owner.resolveRoute ? await owner.resolveRoute(connection) : undefined
    const { allowKeepAlive, poolKey } = resolveManagedHttpPoolTarget({
      channelKey: channel.key,
      ephemeral: channel.ephemeral,
      route: resolvedRoute?.route ?? entry.route,
      proxyScope: resolvedRoute?.proxy ?? entry.proxyEndpoint,
      host: entry.host,
      port: entry.port,
      allowConnectionReuse: !connectionTokens.includes('close')
    })

    let responseEnded = false
    const { outgoing, finish: rawFinish } = await openManagedHttpRequest({
      pool: allowKeepAlive ? owner.httpKeepAlivePool : undefined,
      allowKeepAlive,
      poolKey,
      method: request.method,
      host: entry.host,
      port: Number(entry.port),
      path: target.pathname + target.search,
      headers,
      dial: () => owner.connect(connection),
      onSocket: (wire) => {
        const sentAtStart = wire.bytesWritten
        const receivedAtStart = wire.bytesRead
        connection.countBytes = () => {
          entry.bytesSent = Math.max(0, wire.bytesWritten - sentAtStart)
          entry.bytesReceived = Math.max(0, wire.bytesRead - receivedAtStart)
        }
      },
      onFinish: (error) => {
        httpFirstByte.clear()
        owner.finish(connection, error)
      },
      onWireError: () => failResponse(),
      isResponseEnded: () => responseEnded
    })
    const httpFirstByte = createVerifiedHttpFirstByteTimer({
      getTimeoutMs: () => owner.firstByteStallTimeoutMs?.(connection),
      hasFirstResponse: () => connection.firstResponseAt !== undefined,
      isEnded: () => responseEnded,
      verifyProxyResponsive: owner.verifyProxyResponsiveOnHttpStall
        ? () => owner.verifyProxyResponsiveOnHttpStall!(connection)
        : undefined,
      onConfirmedStall: (stallError) => {
        failResponse(503)
        finish(stallError)
        owner.onFirstByteStall?.(connection)
      }
    })
    const finish = (error?: unknown) => {
      httpFirstByte.clear()
      rawFinish(error)
    }
    httpFirstByte.arm()
    request.on('error', (error) => finish(error))
    response.on('error', (error) => finish(error))
    outgoing.once('response', (answer) => {
      httpFirstByte.clear()
      connection.firstResponseAt ??= Date.now()
      connection.countBytes?.()
      owner.onTraffic?.(connection)
      const reply = withUnbufferedSseHeaders(
        answer.headers,
        Object.fromEntries(
          Object.entries(answer.headers).filter(([name]) => !MANAGED_HOP_HEADERS.has(name))
        )
      )
      response.writeHead(answer.statusCode ?? 502, reply)
      response.flushHeaders()
      if (owner.onDownload) {
        answer.on('data', owner.onDownload)
      }
      answer.on('data', () => {
        connection.lastResponseAt = Date.now()
        connection.countBytes?.()
        owner.onTraffic?.(connection)
      })
      answer.once('end', () => {
        responseEnded = true
      })
      answer.on('error', (error) => {
        finish(error)
        response.destroy()
      })
      answer.pipe(response)
    })
    outgoing.on('error', (error) => {
      finish(error)
      failResponse()
    })
    response.once('finish', () => finish())
    response.once('close', () => finish())
    request.once('aborted', () => finish())
    request.pipe(outgoing)
  } catch (error) {
    if (active) {
      owner.finish(active, error)
      active.upstream?.destroy()
    }
    failResponse(error instanceof TavroShieldBlockedError ? 503 : 502)
  }
}

export { upgradeManagedWebSocket } from './network-websocket-forwarding'
