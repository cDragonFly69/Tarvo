import type { Duplex } from 'node:stream'
import { CAPTURE_CHANNELS, type CaptureChannel } from './capture-channels'
import type { ManagedConnection } from './network-forwarding'

export type ManagedConnectionTraffic = {
  channel: CaptureChannel
  connectionId: string
  host: string
  port: number
  route: 'proxied' | 'direct' | 'blocked'
  bytesSent: number
  bytesReceived: number
  final: boolean
  /** True exactly once per connection, when it is first observed by the destination. */
  firstObservation: boolean
  /** Owning process when the socket metadata named one. */
  processName?: string
  /** End-to-end milliseconds from open to first upstream response byte/headers. Present once per connection. */
  latencyMs?: number
}

/** Telemetry sink for real proxy traffic; never receives URLs, headers or payloads. */
export type ManagedConnectionTrafficObserver = (traffic: ManagedConnectionTraffic) => void

/** Diffs connection byte counters into incremental, exactly-once-observed traffic events. */
export class ManagedConnectionTrafficRecorder {
  private observer?: ManagedConnectionTrafficObserver
  private readonly reportedBytes = new Map<string, { sent: number; received: number }>()
  private readonly seenConnections = new Set<string>()
  private readonly latencyReported = new Set<string>()
  private readonly channels = new WeakMap<Duplex, CaptureChannel>()

  setObserver(observer: ManagedConnectionTrafficObserver | undefined): void {
    this.observer = observer
  }

  rememberChannel(client: Duplex, channel: CaptureChannel): void {
    this.channels.set(client, channel)
  }

  report(connection: ManagedConnection, final: boolean): void {
    const observer = this.observer
    if (!observer) {
      return
    }
    const entry = connection.entry
    const route: ManagedConnectionTraffic['route'] =
      entry.route === 'blocked' ? 'blocked' : entry.route === 'proxy' ? 'proxied' : 'direct'
    const currentSent = Math.max(0, entry.bytesSent ?? 0)
    const currentReceived = Math.max(0, entry.bytesReceived ?? 0)
    const previous = this.reportedBytes.get(entry.id) ?? { sent: 0, received: 0 }
    const sentDelta = currentSent - previous.sent
    const receivedDelta = currentReceived - previous.received
    const firstObservation = !this.seenConnections.has(entry.id)
    const hasFirstResponse = typeof connection.firstResponseAt === 'number'
    const shouldReportLatency = hasFirstResponse && !this.latencyReported.has(entry.id)
    if (!firstObservation && !shouldReportLatency && sentDelta <= 0 && receivedDelta <= 0) {
      return
    }
    this.reportedBytes.set(entry.id, { sent: currentSent, received: currentReceived })
    this.seenConnections.add(entry.id)
    let latencyMs: number | undefined
    if (shouldReportLatency) {
      this.latencyReported.add(entry.id)
      const elapsed = connection.firstResponseAt! - entry.startedAt
      if (Number.isFinite(elapsed) && elapsed >= 0) {
        latencyMs = Math.round(elapsed)
      }
    }
    const channel =
      this.channels.get(connection.client) ??
      CAPTURE_CHANNELS.find((item) => item.processName === entry.processName) ??
      CAPTURE_CHANNELS.find((item) => item.source === entry.source) ??
      CAPTURE_CHANNELS[0]!
    observer({
      channel,
      connectionId: entry.id,
      host: entry.host,
      port: Number(entry.port),
      route,
      bytesSent: Math.max(0, sentDelta),
      bytesReceived: Math.max(0, receivedDelta),
      final,
      firstObservation,
      ...(entry.processName ? { processName: entry.processName } : {}),
      ...(typeof latencyMs === 'number' ? { latencyMs } : {})
    })
    if (final) {
      this.reportedBytes.delete(entry.id)
      this.seenConnections.delete(entry.id)
      this.latencyReported.delete(entry.id)
    }
  }
}
