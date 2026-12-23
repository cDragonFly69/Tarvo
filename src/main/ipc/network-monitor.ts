import { ipcMain, type WebContents } from 'electron'
import type { NetworkMonitorSnapshot } from '../../shared/security/network-monitor-types'
import { NetworkMonitorService } from '../security/network-monitor/network-monitor-service'

let monitor: NetworkMonitorService | null = null
const liveContents = new Set<WebContents>()

function ensureMonitor(): NetworkMonitorService {
  if (monitor) {
    return monitor
  }
  const service = new NetworkMonitorService()
  monitor = service
  service.subscribe((snapshot) => {
    for (const contents of liveContents) {
      if (contents.isDestroyed()) {
        liveContents.delete(contents)
        continue
      }
      contents.send('networkMonitor:update', snapshot)
    }
  })
  return service
}

export function getNetworkMonitorService(): NetworkMonitorService {
  return ensureMonitor()
}

export function recordNetworkMonitorTraffic(
  event: Parameters<NetworkMonitorService['recordTraffic']>[0]
): void {
  ensureMonitor().recordTraffic(event)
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
      sender.once('destroyed', () => liveContents.delete(sender))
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
}

export type { NetworkMonitorSnapshot }
