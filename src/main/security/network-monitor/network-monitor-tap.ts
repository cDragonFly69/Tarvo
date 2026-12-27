import type {
  ManagedConnectionTraffic,
  ManagedConnectionTrafficObserver
} from '../../network/managed/network-service'
import type { CaptureChannel } from '../../network/managed/capture-channels'
import { NetworkMonitorService } from './network-monitor-service'

let monitor: NetworkMonitorService | null = null

function monitorAgentForChannel(channel: CaptureChannel): string {
  switch (channel.key) {
    case 'app':
      return 'tavro'
    case 'browser':
      return 'other'
    case 'claude':
    case 'claude-deepseek':
    case 'claude-zhipu':
    case 'claude-openai':
    case 'claude-agy':
    case 'agent-claude':
      return channel.processName ?? 'claude'
    case 'codex':
      return channel.processName ?? 'codex'
    case 'agy':
      return channel.processName ?? 'antigravity'
    case 'deepseek':
      return channel.processName ?? 'deepseek'
    case 'executor':
      return channel.processName ?? 'other'
    default:
      return channel.processName ?? channel.key
  }
}

let snapshotListener: (snapshot: unknown) => void = () => {}
let liveListener: (payload: unknown) => void = () => {}
let claudeTrafficListener: (() => void) | null = null

export function setNetworkMonitorListeners(listeners: {
  onSnapshot: (snapshot: unknown) => void
  onLive: (payload: unknown) => void
}): void {
  snapshotListener = listeners.onSnapshot
  liveListener = listeners.onLive
}

export function setManagedClaudeTrafficListener(listener: (() => void) | null): void {
  claudeTrafficListener = listener
}

export function getOrCreateNetworkMonitorService(options?: {
  stabilityStoragePath?: string
}): NetworkMonitorService {
  if (monitor) {
    if (options?.stabilityStoragePath) {
      monitor.setStabilityStoragePath(options.stabilityStoragePath)
    }
    return monitor
  }
  const service = new NetworkMonitorService(
    options?.stabilityStoragePath
      ? { stabilityStoragePath: options.stabilityStoragePath }
      : undefined
  )
  monitor = service
  service.subscribe((snapshot) => snapshotListener(snapshot))
  service.subscribeLive((event) => liveListener({ event }))
  return service
}

export function recordManagedNetworkMonitorTraffic(traffic: ManagedConnectionTraffic): void {
  const service = getOrCreateNetworkMonitorService()
  const base = {
    agent: monitorAgentForChannel(traffic.channel),
    domain: traffic.host,
    routeType: traffic.route,
    countryCode: undefined as string | undefined
  }
  if (
    traffic.channel.key === 'claude' ||
    traffic.channel.key === 'agent-claude' ||
    traffic.channel.key.startsWith('claude-') ||
    base.agent.toLowerCase() === 'claude'
  ) {
    claudeTrafficListener?.()
  }
  const bytes = traffic.bytesSent + traffic.bytesReceived
  const rawSource = traffic.processName?.trim() ?? ''
  const sourceLabel =
    /^(claude|codex|agy|antigravity|deepseek|grok|zhipu|zcode|openai|gemini|tavro)$/i.test(
      rawSource
    )
      ? undefined
      : rawSource
  if (traffic.firstObservation) {
    service.recordTraffic({
      ...base,
      bytes,
      bytesReceived: traffic.bytesReceived,
      ...(sourceLabel ? { sourceLabel } : {}),
      ...(typeof traffic.latencyMs === 'number' ? { latencyMs: traffic.latencyMs } : {})
    })
    return
  }
  if (bytes > 0 || typeof traffic.latencyMs === 'number') {
    service.recordLiveTrafficBytes({
      ...base,
      bytes,
      bytesReceived: traffic.bytesReceived,
      ...(typeof traffic.latencyMs === 'number' ? { latencyMs: traffic.latencyMs } : {})
    })
  }
}

let managedObserverInstalled = false

export function installManagedNetworkMonitorTap(service: {
  setConnectionTrafficObserver?: (observer: ManagedConnectionTrafficObserver) => void
}): void {
  if (managedObserverInstalled) {
    return
  }
  if (typeof service.setConnectionTrafficObserver !== 'function') {
    return
  }
  managedObserverInstalled = true
  service.setConnectionTrafficObserver((traffic) => recordManagedNetworkMonitorTraffic(traffic))
}

export function resetNetworkMonitorTapForTests(): void {
  monitor?.setActive(false)
  monitor = null
  managedObserverInstalled = false
  claudeTrafficListener = null
}
