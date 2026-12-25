import type {
  NetworkConnectionStatus,
  NetworkMonitorAgentId,
  NetworkRecentConnection
} from '../../../shared/security/network-monitor-types'

const MAX_RECENT_CONNECTIONS = 50

export function recentConnectionKey(
  agent: NetworkMonitorAgentId,
  domain: string,
  routeType: NetworkConnectionStatus,
  countryCode: string | undefined
): string {
  return [domain, agent, routeType, (countryCode ?? '').toUpperCase()].join('|')
}

export type RecentConnectionInput = {
  agent: NetworkMonitorAgentId
  domain: string
  routeType: NetworkConnectionStatus
  countryCode: string
  count: number
  lastSeenAt: number
  bytesTotal: number
  sourceLabel?: string
}

/** Bounded bookkeeping of recent connections with per-row count and byte totals. */
export class RecentConnectionLedger {
  private readonly connections = new Map<string, NetworkRecentConnection>()

  upsert(input: RecentConnectionInput, lookupKeys: readonly string[], ownKey: string): void {
    const existing = lookupKeys
      .map((key) => this.connections.get(key))
      .find((row): row is NetworkRecentConnection => row !== undefined)
    const next: NetworkRecentConnection = {
      domain: input.domain,
      agent: input.agent,
      routeType: input.routeType,
      countryCode: input.countryCode,
      count: input.count,
      lastSeenAt: input.lastSeenAt,
      bytesTotal: (existing?.bytesTotal ?? 0) + input.bytesTotal,
      ...(input.sourceLabel ? { sourceLabel: input.sourceLabel } : {})
    }
    for (const candidate of [ownKey, ...lookupKeys]) {
      this.connections.delete(candidate)
    }
    this.connections.set(ownKey, next)
    while (this.connections.size > MAX_RECENT_CONNECTIONS) {
      const oldest = this.connections.keys().next()
      if (oldest.done) {
        break
      }
      this.connections.delete(oldest.value)
    }
  }

  get(key: string): NetworkRecentConnection | undefined {
    return this.connections.get(key)
  }

  /** Moves rows recorded before the first exit probe into rows under the resolved country. */
  backfillCountry(code: string): void {
    for (const [key, connection] of Array.from(this.connections.entries())) {
      if (
        connection.routeType === 'blocked' ||
        (connection.countryCode && connection.countryCode !== '--')
      ) {
        continue
      }
      const nextKey = recentConnectionKey(
        connection.agent,
        connection.domain,
        connection.routeType,
        code
      )
      const existing = this.connections.get(nextKey)
      this.connections.delete(key)
      this.connections.set(nextKey, {
        ...connection,
        countryCode: code,
        count: connection.count + (existing ? existing.count : 0),
        bytesTotal: (connection.bytesTotal ?? 0) + (existing?.bytesTotal ?? 0),
        lastSeenAt: Math.max(connection.lastSeenAt, existing?.lastSeenAt ?? 0)
      })
    }
  }

  snapshot(): NetworkRecentConnection[] {
    return Array.from(this.connections.values()).sort((a, b) => b.lastSeenAt - a.lastSeenAt)
  }
}
