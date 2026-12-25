import type {
  NetworkAgentMetrics,
  NetworkConnectionStatus,
  NetworkMonitorAgentId,
  NetworkRecentConnection,
  NetworkRouteMode
} from '../../../shared/security/network-monitor-types'
import { isNaturallyDirectHost } from '../../../shared/security/network-direct-hosts'
import {
  IDLE_ACTIVITY_BUCKETS,
  NETWORK_ACTIVITY_BUCKET_COUNT
} from '../../../shared/security/network-activity-buckets'

export const ACTIVITY_BUCKET_COUNT = NETWORK_ACTIVITY_BUCKET_COUNT
export const ACTIVITY_BUCKET_MS = 5_000

export { IDLE_ACTIVITY_BUCKETS }

export type ActivitySample = { at: number; bytes: number }

type AgentActivity = {
  bytesTotal: number
  blockedCount: number
  directCount: number
  healthSegments: number
  lastRoute: NetworkConnectionStatus | null
  lastLatencyMs: number | null
  recentEvents: readonly ActivitySample[]
}

export function activitySampleKey(
  agent: NetworkMonitorAgentId,
  domain: string,
  routeType: NetworkConnectionStatus
): string {
  return `${agent}|${domain}|${routeType}`
}

export function activityBucketsFromSamples(
  samples: readonly ActivitySample[],
  now: number
): readonly number[] {
  const totals = Array.from({ length: ACTIVITY_BUCKET_COUNT }, () => 0)
  const start = now - ACTIVITY_BUCKET_COUNT * ACTIVITY_BUCKET_MS
  for (const sample of samples) {
    if (!Number.isFinite(sample.at) || sample.at < start || sample.at > now) {
      continue
    }
    const weight = Number.isFinite(sample.bytes) && sample.bytes > 0 ? sample.bytes : 1
    let index = Math.floor((sample.at - start) / ACTIVITY_BUCKET_MS)
    if (index >= ACTIVITY_BUCKET_COUNT) {
      index = ACTIVITY_BUCKET_COUNT - 1
    }
    if (index < 0) {
      continue
    }
    totals[index] += weight
  }
  let peak = 0
  for (const value of totals) {
    if (value > peak) {
      peak = value
    }
  }
  if (peak <= 0) {
    return IDLE_ACTIVITY_BUCKETS
  }
  return totals.map((value) => (value <= 0 ? 0 : Math.min(1, value / peak)))
}

function routeModeFor(
  agent: NetworkMonitorAgentId,
  bytesTotal: number,
  lastRoute: NetworkConnectionStatus | null
): NetworkRouteMode {
  if (lastRoute === 'proxied') {
    return 'proxied'
  }
  if (lastRoute === 'direct' || bytesTotal > 0) {
    return agent === 'tavro' ? 'self-ip' : 'direct'
  }
  return agent === 'tavro' ? 'self-ip' : 'idle'
}

export function decorateAgent(
  agent: NetworkMonitorAgentId,
  state: AgentActivity | undefined,
  now: number,
  probeLatencyMs: number | null
): NetworkAgentMetrics {
  const bytesTotal = state?.bytesTotal ?? 0
  const lastLatency = state?.lastLatencyMs
  const latencyMs =
    typeof lastLatency === 'number'
      ? lastLatency
      : agent === 'tavro' && typeof probeLatencyMs === 'number'
        ? probeLatencyMs
        : null
  return {
    agent,
    bytesTotal,
    blockedCount: state?.blockedCount ?? 0,
    directCount: state?.directCount ?? 0,
    healthSegments: state?.healthSegments ?? 0,
    latencyMs,
    activityBuckets: activityBucketsFromSamples(state?.recentEvents ?? [], now),
    routeMode: routeModeFor(agent, bytesTotal, state?.lastRoute ?? null)
  }
}

const HEALTH_WINDOW_MS = 5 * 60 * 1000

export function healthSegmentsFor(
  state: { bytesTotal: number; recentEvents: { at: number; healthy: boolean }[] },
  now: number,
  gradeRankValue: number
): number {
  const cutoff = now - HEALTH_WINDOW_MS
  state.recentEvents = state.recentEvents.filter((event) => event.at >= cutoff)
  if (state.recentEvents.length === 0 || state.bytesTotal === 0) {
    return 0
  }
  const connected = state.recentEvents.filter((event) => event.healthy).length
  if (connected === 0) {
    return 0
  }
  const ratio = Math.max(
    0,
    Math.min(1, (connected / state.recentEvents.length) * (gradeRankValue / 3))
  )
  return Math.max(1, Math.min(10, Math.round(ratio * 10)))
}

export function recordActivitySample(input: {
  state: {
    lastRoute: NetworkConnectionStatus | null
    lastLatencyMs: number | null
    healthSegments: number
    recentEvents: { at: number; healthy: boolean; bytes: number }[]
  }
  agent: NetworkMonitorAgentId
  domain: string
  routeType: NetworkConnectionStatus
  bytes: number
  latencyMs: number | null | undefined
  at: number
  samples: Map<string, ActivitySample[]>
  latency: Map<string, number>
  healthSegments: (at: number) => number
}): void {
  const safeBytes = Number.isFinite(input.bytes) ? Math.max(0, input.bytes) : 0
  if (input.routeType !== 'blocked') {
    input.state.lastRoute = input.routeType
  }
  const key = activitySampleKey(input.agent, input.domain, input.routeType)
  if (
    typeof input.latencyMs === 'number' &&
    Number.isFinite(input.latencyMs) &&
    input.latencyMs >= 0
  ) {
    const rounded = Math.round(input.latencyMs)
    input.state.lastLatencyMs = rounded
    input.latency.set(key, rounded)
  }
  const weight = safeBytes > 0 ? safeBytes : input.routeType === 'blocked' ? 0 : 1
  input.state.recentEvents.push({
    at: input.at,
    healthy: input.routeType !== 'blocked',
    bytes: weight
  })
  input.state.healthSegments = input.healthSegments(input.at)
  if (weight <= 0) {
    return
  }
  const bucketSamples = input.samples.get(key) ?? []
  bucketSamples.push({ at: input.at, bytes: weight })
  const cutoff = input.at - ACTIVITY_BUCKET_COUNT * ACTIVITY_BUCKET_MS
  input.samples.set(key, bucketSamples.filter((sample) => sample.at >= cutoff).slice(-240))
}

export function decorateConnection(
  row: NetworkRecentConnection,
  samples: readonly ActivitySample[],
  latencyMs: number | null,
  now: number
): NetworkRecentConnection {
  return {
    ...row,
    latencyMs,
    activityBuckets: activityBucketsFromSamples(samples, now),
    isNaturallyDirect: isNaturallyDirectHost(row.domain)
  }
}
