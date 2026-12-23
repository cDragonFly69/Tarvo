import { ipcMain, type WebContents } from 'electron'
import type {
  NetworkMonitorLivePayload,
  NetworkMonitorSnapshot
} from '../../shared/security/network-monitor-types'
import type {
  ManagedConnectionTraffic,
  ManagedConnectionTrafficObserver
} from '../network/managed/network-service'
import { NetworkMonitorService } from '../security/network-monitor/network-monitor-service'
import type { CaptureChannel } from '../network/managed/capture-channels'

let monitor: NetworkMonitorService | null = null
const liveContents = new Set<WebContents>()
const watchedContents = new WeakSet<WebContents>()

function monitorAgentForChannel(channel: CaptureChannel): string {
  switch (channel.key) {
    case 'app':
      return 'other'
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

function broadcast<T>(channel: string, payload: T): void {
  for (const contents of liveContents) {
    if (contents.isDestroyed()) {
      liveContents.delete(contents)
      continue
    }
    contents.send(channel, payload)
  }
}

function ensureMonitor(): NetworkMonitorService {
  if (monitor) {
    return monitor
  }
  const service = new NetworkMonitorService()
  monitor = service
  service.subscribe((snapshot) => broadcast('networkMonitor:update', snapshot))
  service.subscribeLive((event) => {
    const payload: NetworkMonitorLivePayload = { event }
    broadcast('networkMonitor:live', payload)
  })
  return service
}

export function getNetworkMonitorService(): NetworkMonitorService {
  return ensureMonitor()
}

/** Real proxy/session telemetry entry: every call comes from an observed transfer, never a synthetic launch. */
export function recordNetworkMonitorTraffic(
  event: Parameters<NetworkMonitorService['recordTraffic']>[0]
): void {
  if (event.incrementConnection) {
    ensureMonitor().recordTraffic(event)
    return
  }
  ensureMonitor().recordLiveTrafficBytes(event)
}

/** Apply connection-level deltas from the managed proxy forwarding layer. */
export function recordManagedNetworkMonitorTraffic(traffic: ManagedConnectionTraffic): void {
  const base = {
    agent: monitorAgentForChannel(traffic.channel),
    domain: traffic.host,
    routeType: traffic.route,
    countryCode: undefined as string | undefined
  }
  const bytes = traffic.bytesSent + traffic.bytesReceived
  if (traffic.firstObservation) {
    ensureMonitor().recordTraffic({ ...base, bytes })
    return
  }
  if (bytes > 0) {
    ensureMonitor().recordLiveTrafficBytes({ ...base, bytes })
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

let registered = false

export function registerNetworkMonitorHandlers(): void {
  if (registered) {
    return
  }
  registered = true
  ipcMain.handle('networkMonitor:getSnapshot', () => ensureMonitor().getSnapshot())
  ipcMain.handle('networkMonitor:refreshEgress', () => ensureMonitor().refreshEgress())
  ipcMain.on('networkMonitor:setActive', (event, active: boolean) => {
    const sender = event.sender
    liveContents.delete(sender)
    if (active) {
      liveContents.add(sender)
      if (!watchedContents.has(sender)) {
        watchedContents.add(sender)
        sender.once('destroyed', () => {
          liveContents.delete(sender)
        })
      }
      ensureMonitor().setActive(true)
      if (!sender.isDestroyed()) {
        sender.send('networkMonitor:update', ensureMonitor().getSnapshot())
      }
      return
    }
    if (liveContents.size === 0) {
      monitor?.setActive(false)
    }
  })
}

export function resetNetworkMonitorForTests(): void {
  monitor?.setActive(false)
  monitor = null
  liveContents.clear()
  managedObserverInstalled = false
}

export type { NetworkMonitorSnapshot }
