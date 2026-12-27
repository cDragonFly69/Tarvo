// Bounded, route-scoped HTTP/1.1 Keep-Alive agent pool for managed HTTP forwarding.
// Keys isolate (channel, route, host, port) so different security routes never share sockets,
// and clear() tears down every pooled agent immediately on settings/proxy/shield changes.

import { Agent as HttpAgent, request as httpRequest, type ClientRequest } from 'node:http'
import { Socket } from 'node:net'
import type { Duplex } from 'node:stream'

const MAX_POOL_KEYS = 32
const MAX_SOCKETS_PER_KEY = 4
const MAX_FREE_SOCKETS_PER_KEY = 4
const IDLE_SOCKET_TIMEOUT_MS = 30_000

type PooledAgentEntry = {
  agent: HttpAgent
  pendingDials: (() => Promise<Socket>)[]
}

export function resolveManagedHttpPoolTarget(input: {
  channelKey: string
  ephemeral?: boolean
  route: string | null | undefined
  proxyScope?: string
  host: string
  port: string | number
  allowConnectionReuse: boolean
}): { allowKeepAlive: boolean; poolKey: string } {
  const allowKeepAlive =
    input.allowConnectionReuse &&
    !input.ephemeral &&
    (input.route === 'direct' || input.route === 'proxy')
  const poolKey = allowKeepAlive
    ? `${input.channelKey}\0${input.route}\0${input.proxyScope ?? ''}\0${input.host}:${input.port}`
    : ''
  return { allowKeepAlive, poolKey }
}

export async function openManagedHttpRequest(input: {
  pool?: ManagedHttpKeepAlivePool
  allowKeepAlive: boolean
  poolKey: string
  method: string | undefined
  host: string
  port: number
  path: string
  headers: Record<string, string | string[] | undefined>
  dial: () => Promise<Duplex>
  onSocket: (wire: Socket) => void
  onFinish: (error?: unknown) => void
  onWireError: (error: unknown) => void
  isResponseEnded: () => boolean
}): Promise<{ outgoing: ClientRequest; finish: (error?: unknown) => void }> {
  if (input.pool && input.allowKeepAlive) {
    return input.pool.openManagedRequest({
      ...input,
      headers: { ...input.headers, connection: 'keep-alive' }
    })
  }
  return openSingleUseManagedRequest({
    ...input,
    headers: { ...input.headers, connection: 'close' }
  })
}

export async function openSingleUseManagedRequest(input: {
  method: string | undefined
  host: string
  port: number
  path: string
  headers: Record<string, string | string[] | undefined>
  dial: () => Promise<Duplex>
  onSocket: (wire: Socket) => void
  onFinish: (error?: unknown) => void
  onWireError: (error: unknown) => void
}): Promise<{ outgoing: ClientRequest; finish: (error?: unknown) => void }> {
  const upstream = await input.dial()
  if (!(upstream instanceof Socket)) {
    throw new Error('Managed HTTP forwarding requires a network socket.')
  }
  upstream.setNoDelay(true)
  input.onSocket(upstream)
  const agent = new HttpAgent({ keepAlive: false })
  agent.createConnection = () => upstream
  const outgoing = httpRequest({
    method: input.method,
    hostname: input.host,
    port: input.port,
    path: input.path,
    headers: input.headers,
    agent
  })
  const finish = (error?: unknown) => {
    input.onFinish(error)
    outgoing.destroy()
    agent.destroy()
    upstream.destroy()
  }
  upstream.on('error', (error) => {
    finish(error)
    input.onWireError(error)
  })
  return { outgoing, finish }
}

export class ManagedHttpKeepAlivePool {
  private readonly maxPoolKeys: number
  private readonly entries = new Map<string, PooledAgentEntry>()

  constructor(options?: { maxPoolKeys?: number }) {
    this.maxPoolKeys = Math.max(1, options?.maxPoolKeys ?? MAX_POOL_KEYS)
  }

  private selectEvictionKey(): string | undefined {
    let fallbackIdle: string | undefined
    for (const [key, entry] of this.entries) {
      const hasActiveSockets = Object.keys(entry.agent.sockets).length > 0
      if (!hasActiveSockets && entry.pendingDials.length === 0) {
        return key
      }
      if (!hasActiveSockets && fallbackIdle === undefined) {
        fallbackIdle = key
      }
    }
    return fallbackIdle ?? this.entries.keys().next().value
  }

  acquireAgent(poolKey: string, dial: () => Promise<Socket>): HttpAgent {
    let entry = this.entries.get(poolKey)
    if (entry) {
      // Refresh LRU position.
      this.entries.delete(poolKey)
      this.entries.set(poolKey, entry)
    } else {
      if (this.entries.size >= this.maxPoolKeys) {
        const evictKey = this.selectEvictionKey()
        if (evictKey !== undefined) {
          const evicted = this.entries.get(evictKey)
          this.entries.delete(evictKey)
          if (evicted) {
            evicted.pendingDials.length = 0
            evicted.agent.destroy()
          }
        }
      }
      const pendingDials: (() => Promise<Socket>)[] = []
      const agent = new HttpAgent({
        keepAlive: true,
        keepAliveMsecs: IDLE_SOCKET_TIMEOUT_MS,
        maxSockets: MAX_SOCKETS_PER_KEY,
        maxFreeSockets: MAX_FREE_SOCKETS_PER_KEY,
        timeout: IDLE_SOCKET_TIMEOUT_MS
      })
      agent.createConnection = ((
        _options: unknown,
        callback?: (error: Error | null, socket?: Socket) => void
      ) => {
        const nextDial = pendingDials.shift()
        if (!nextDial) {
          callback?.(new Error('Managed HTTP keep-alive pool had no dialer for new socket.'))
          return undefined as unknown as Socket
        }
        void nextDial().then(
          (socket) => {
            socket.setNoDelay(true)
            callback?.(null, socket)
          },
          (error: unknown) => {
            callback?.(error instanceof Error ? error : new Error(String(error)))
          }
        )
        return undefined as unknown as Socket
      }) as typeof agent.createConnection
      entry = { agent, pendingDials }
      this.entries.set(poolKey, entry)
    }
    entry.pendingDials.push(dial)
    return entry.agent
  }

  /** Remove an unused dialer when the agent reused an already-open keep-alive socket. */
  releaseUnusedDial(poolKey: string, dial: () => Promise<Socket>): void {
    const entry = this.entries.get(poolKey)
    if (!entry) {
      return
    }
    const index = entry.pendingDials.indexOf(dial)
    if (index !== -1) {
      entry.pendingDials.splice(index, 1)
    }
  }

  clear(): void {
    for (const entry of this.entries.values()) {
      entry.pendingDials.length = 0
      entry.agent.destroy()
    }
    this.entries.clear()
  }

  clearMatchingHosts(predicate: (host: string) => boolean): number {
    let removed = 0
    for (const [key, entry] of this.entries) {
      const target = key.slice(key.lastIndexOf('\0') + 1)
      const host = target.startsWith('[')
        ? target.slice(1, target.indexOf(']'))
        : target.slice(0, target.lastIndexOf(':'))
      if (!predicate(host)) {
        continue
      }
      entry.pendingDials.length = 0
      entry.agent.destroy()
      this.entries.delete(key)
      removed += 1
    }
    return removed
  }

  get size(): number {
    return this.entries.size
  }

  openManagedRequest(input: {
    poolKey: string
    method: string | undefined
    host: string
    port: number
    path: string
    headers: Record<string, string | string[] | undefined>
    dial: () => Promise<Duplex>
    onSocket: (wire: Socket) => void
    onFinish: (error?: unknown) => void
    isResponseEnded: () => boolean
  }): { outgoing: ClientRequest; finish: (error?: unknown) => void } {
    const dialSocket = async (): Promise<Socket> => {
      const upstream = await input.dial()
      if (!(upstream instanceof Socket)) {
        upstream.destroy()
        throw new Error('Managed HTTP forwarding requires a network socket.')
      }
      return upstream
    }
    const agent = this.acquireAgent(input.poolKey, dialSocket)
    const outgoing = httpRequest({
      method: input.method,
      hostname: input.host,
      port: input.port,
      path: input.path,
      headers: input.headers,
      agent
    })
    let settled = false
    const finish = (error?: unknown) => {
      if (settled) {
        return
      }
      settled = true
      this.releaseUnusedDial(input.poolKey, dialSocket)
      input.onFinish(error)
      if (error || !input.isResponseEnded()) {
        outgoing.destroy()
      }
    }
    outgoing.once('socket', (wire) => {
      this.releaseUnusedDial(input.poolKey, dialSocket)
      wire.setNoDelay(true)
      input.onSocket(wire)
    })
    return { outgoing, finish }
  }
}
