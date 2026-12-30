import type { NetworkSource } from '../../../shared/network/managed-network'
import { invalidateSystemDnsCache } from './claude-leak-health'
import type { ManagedConnection } from './network-forwarding'
import type { ManagedHttpKeepAlivePool } from './network-http-keepalive-pool'
import { loopbackHost, normalizeHost } from './network-policy'

const CLAUDE_ORIGIN_SUFFIXES = ['anthropic.com', 'claude.ai', 'claude.com'] as const
const RESUME_REVERIFY_TIMEOUT_MS = 4_000

export function isClaudeOriginHost(host: string): boolean {
  const normalized = normalizeHost(host)
  if (!normalized) {
    return false
  }
  return CLAUDE_ORIGIN_SUFFIXES.some(
    (suffix) => normalized === suffix || normalized.endsWith(`.${suffix}`)
  )
}

/** Any request to Claude, whoever sends it: a `claude` typed in a terminal, or a browser page. */
export function isClaudeTraffic(entry: { source: NetworkSource; host: string }): boolean {
  return !loopbackHost(entry.host) && (entry.source === 'claude' || isClaudeOriginHost(entry.host))
}

export type NetworkLifecyclePowerMonitor = {
  on(event: 'suspend' | 'resume', listener: () => void): unknown
  off?(event: 'suspend' | 'resume', listener: () => void): unknown
  removeListener?(event: 'suspend' | 'resume', listener: () => void): unknown
}

export type NetworkLifecycleTarget = {
  handleSystemSuspend: () => number
  handleSystemResume: (reverifyEgress?: () => Promise<unknown>) => Promise<void>
}

export type InstallNetworkLifecycleGuardOptions = {
  network: NetworkLifecycleTarget
  powerMonitor: NetworkLifecyclePowerMonitor
  reverifyEgress?: () => Promise<unknown>
}

export type DisconnectExternalOptions = {
  hostPredicate?: (host: string) => boolean
  sourcePredicate?: (source: NetworkSource) => boolean
  onDisconnect?: (connection: ManagedConnection) => void
}

export class NetworkLifecycleGate {
  private suspended = false
  private suspendGeneration = 0
  private resumeGate: Promise<void> | null = null

  constructor(
    private readonly deps: {
      active: Map<string, ManagedConnection>
      httpKeepAlivePool: ManagedHttpKeepAlivePool
      finish: (connection: ManagedConnection, error?: unknown) => void
    }
  ) {}

  get isSuspended(): boolean {
    return this.suspended
  }

  disconnectExternal(reasonCode: string, options?: DisconnectExternalOptions): number {
    const { hostPredicate, sourcePredicate, onDisconnect } = options ?? {}
    if (hostPredicate) {
      this.deps.httpKeepAlivePool.clearMatchingHosts(hostPredicate)
    } else {
      this.deps.httpKeepAlivePool.clear()
    }
    let disconnected = 0
    for (const connection of Array.from(this.deps.active.values())) {
      const { host, source } = connection.entry
      if (loopbackHost(host)) {
        continue
      }
      const matchesHost = hostPredicate ? hostPredicate(host) : false
      const matchesSource = sourcePredicate ? sourcePredicate(source) : false
      if ((hostPredicate || sourcePredicate) && !matchesHost && !matchesSource) {
        continue
      }
      onDisconnect?.(connection)
      connection.abort.abort()
      this.deps.finish(connection, { code: reasonCode })
      connection.client.destroy()
      connection.upstream?.destroy()
      disconnected += 1
    }
    return disconnected
  }

  disconnectClaude(
    reasonCode = 'CLAUDE_ACCOUNT_SWITCHED',
    options?: Pick<DisconnectExternalOptions, 'onDisconnect'>
  ): number {
    return this.disconnectExternal(reasonCode, {
      hostPredicate: isClaudeOriginHost,
      sourcePredicate: (source) => source === 'claude',
      onDisconnect: options?.onDisconnect
    })
  }

  handleSuspend(): number {
    this.suspended = true
    this.suspendGeneration += 1
    this.resumeGate = null
    return this.disconnectExternal('SYSTEM_SUSPENDED')
  }

  handleResume(reverifyEgress?: () => Promise<unknown>): Promise<void> {
    const generation = ++this.suspendGeneration
    this.disconnectExternal('SYSTEM_RESUMED')
    invalidateSystemDnsCache()
    let reverifyPromise: Promise<unknown> | undefined
    if (reverifyEgress) {
      try {
        reverifyPromise = Promise.resolve(reverifyEgress()).catch(() => undefined)
      } catch {
        reverifyPromise = Promise.resolve()
      }
    }
    const verify = reverifyPromise
      ? Promise.race([
          reverifyPromise,
          new Promise<void>((resolve) => {
            const timer = setTimeout(resolve, RESUME_REVERIFY_TIMEOUT_MS)
            timer.unref?.()
          })
        ]).then(() => undefined)
      : Promise.resolve()
    const gate = verify.finally(() => {
      if (this.suspendGeneration === generation) {
        this.suspended = false
        if (this.resumeGate === gate) {
          this.resumeGate = null
        }
      }
    })
    this.resumeGate = gate
    return gate
  }

  async waitUntilResumed(signal: AbortSignal): Promise<void> {
    const gate = this.resumeGate
    if (!this.suspended && !gate) {
      return
    }
    if (this.suspended && !gate) {
      throw Object.assign(new Error('Managed network is suspended while system sleeps.'), {
        code: 'NETWORK_SUSPENDED'
      })
    }
    if (!gate) {
      return
    }
    await new Promise<void>((resolve, reject) => {
      if (signal.aborted) {
        reject(new Error('Connection cancelled.'))
        return
      }
      const onAbort = () => reject(new Error('Connection cancelled.'))
      signal.addEventListener('abort', onAbort, { once: true })
      void gate.finally(() => {
        signal.removeEventListener('abort', onAbort)
        resolve()
      })
    })
  }
}

/** Cuts external managed proxy tunnels on OS sleep and re-verifies egress on wake. */
export function installNetworkLifecycleGuard(
  options: InstallNetworkLifecycleGuardOptions
): () => void {
  const { network, powerMonitor, reverifyEgress } = options
  let disposed = false

  const onSuspend = (): void => {
    if (!disposed) {
      network.handleSystemSuspend()
    }
  }

  const onResume = (): void => {
    if (!disposed) {
      void network.handleSystemResume(reverifyEgress).catch((error) => {
        console.warn('[managed-network] Egress re-verification after wake failed:', error)
      })
    }
  }

  powerMonitor.on('suspend', onSuspend)
  powerMonitor.on('resume', onResume)

  return () => {
    if (disposed) {
      return
    }
    disposed = true
    if (typeof powerMonitor.off === 'function') {
      powerMonitor.off('suspend', onSuspend)
      powerMonitor.off('resume', onResume)
    } else if (typeof powerMonitor.removeListener === 'function') {
      powerMonitor.removeListener('suspend', onSuspend)
      powerMonitor.removeListener('resume', onResume)
    }
  }
}
