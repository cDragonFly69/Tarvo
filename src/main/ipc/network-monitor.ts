import { app, ipcMain, type WebContents } from 'electron'
import { join } from 'node:path'
import type {
  NetworkMonitorLivePayload,
  NetworkMonitorSnapshot,
  PinProxyNodeRequest
} from '../../shared/security/network-monitor-types'
import { checkProxyLeaks } from '../network/managed/proxy-leak-check'
import { detectSystemHttpProxy } from '../network/managed/system-proxy-probe'
import { probeTcpProxyEndpoint } from '../network/managed/tcp-proxy-probe'
import {
  getManagedNetworkIfConfigured,
  isManagedNetworkProtectionActive,
  syncMainProcessNetworkCapture
} from '../network/managed/network-desktop'
import type { ManagedConnectionTrafficObserver } from '../network/managed/network-service'
import { ensureElectronProxyFromEnvironment } from '../network/proxy-settings'
import {
  getOrCreateNetworkMonitorService,
  installManagedNetworkMonitorTap as installTap,
  resetNetworkMonitorTapForTests,
  setNetworkMonitorListeners
} from '../security/network-monitor/network-monitor-tap'
import { runNetworkDeepAudit } from '../security/network-monitor/network-deep-audit'
import { optimizeNetworkFromDeepAudit } from '../security/network-monitor/network-deep-audit-optimizer'
import {
  primaryProxyUrlForCandidates,
  resolveProbeCandidates
} from '../security/network-monitor/proxy-client-detect'
import { findFastestSafeProxyNode } from '../security/network-monitor/proxy-controller-node-benchmark'
import {
  getProxyControllerClient,
  resetProxyControllerClientForTests
} from '../security/network-monitor/proxy-controller-client'
import { detectLocalProxyCandidates } from '../security/shield/shield-auto-detect'
import { notifyClaudeGuardActivity } from './claude-guard'

const liveContents = new Set<WebContents>()
const watchedContents = new WeakSet<WebContents>()

function broadcast<T>(channel: string, payload: T): void {
  let removed = false
  for (const contents of liveContents) {
    if (contents.isDestroyed()) {
      liveContents.delete(contents)
      removed = true
      continue
    }
    contents.send(channel, payload)
  }
  if (removed && liveContents.size === 0) {
    getOrCreateNetworkMonitorService().setActive(false)
  }
}

function resolveStabilityStoragePath(): string | undefined {
  try {
    if (typeof app?.getPath === 'function') {
      return join(app.getPath('userData'), 'network-egress-stability.json')
    }
  } catch {
    // Tests and non-Electron environments omit persistent userData storage.
  }
  return undefined
}

function ensureMonitor() {
  setNetworkMonitorListeners({
    onSnapshot: (snapshot) =>
      broadcast('networkMonitor:update', snapshot as NetworkMonitorSnapshot),
    onLive: (payload) => broadcast('networkMonitor:live', payload as NetworkMonitorLivePayload)
  })
  return getOrCreateNetworkMonitorService({
    stabilityStoragePath: resolveStabilityStoragePath()
  })
}

export function getNetworkMonitorService() {
  return ensureMonitor()
}

/** Real proxy/session telemetry entry: every call comes from an observed transfer, never a synthetic launch. */
export function recordNetworkMonitorTraffic(
  event: Parameters<ReturnType<typeof ensureMonitor>['recordTraffic']>[0]
): void {
  if (event.agent.toLowerCase() === 'claude') {
    notifyClaudeGuardActivity()
  }
  if (event.incrementConnection) {
    ensureMonitor().recordTraffic(event)
    return
  }
  ensureMonitor().recordLiveTrafficBytes(event)
}

export function installManagedNetworkMonitorTap(service: {
  setConnectionTrafficObserver?: (observer: ManagedConnectionTrafficObserver) => void
}): void {
  installTap(service)
}

export function parsePinProxyNodeRequest(raw: unknown): PinProxyNodeRequest | undefined {
  if (raw === undefined) {
    return undefined
  }
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new TypeError('Invalid pinProxyNode request: expected an object.')
  }
  const proto = Object.getPrototypeOf(raw)
  if (proto !== Object.prototype && proto !== null) {
    throw new TypeError('Invalid pinProxyNode request: expected a plain object.')
  }
  const record = raw as Record<string, unknown>
  const validated: PinProxyNodeRequest = {}
  if (record.node !== undefined) {
    if (typeof record.node !== 'string') {
      throw new TypeError('Invalid pinProxyNode request: node must be a string.')
    }
    validated.node = record.node
  }
  if (record.groupName !== undefined) {
    if (typeof record.groupName !== 'string') {
      throw new TypeError('Invalid pinProxyNode request: groupName must be a string.')
    }
    validated.groupName = record.groupName
  }
  if (record.restore !== undefined) {
    if (typeof record.restore !== 'boolean') {
      throw new TypeError('Invalid pinProxyNode request: restore must be a boolean.')
    }
    validated.restore = record.restore
  }
  return validated
}

let registered = false

export function registerNetworkMonitorHandlers(): void {
  if (registered) {
    return
  }
  registered = true
  ipcMain.handle('networkMonitor:getSnapshot', () => ensureMonitor().getSnapshot())
  ipcMain.handle('networkMonitor:refreshEgress', () => ensureMonitor().refreshEgress())
  ipcMain.handle('networkMonitor:checkLeaks', (_event, options?: { forceRefresh?: boolean }) => {
    const settings = getManagedNetworkIfConfigured()?.settingsSnapshot().settings
    return checkProxyLeaks(
      {
        configured: Boolean(settings?.proxyUrl || settings?.claudeProxy.url),
        strict: settings?.strictProxy === true
      },
      { forceRefresh: options?.forceRefresh === true }
    )
  })
  const executeDeepAudit = async () => {
    const managed = getManagedNetworkIfConfigured()
    const managedStatus = managed?.settingsSnapshot()
    const strictProxy = isManagedNetworkProtectionActive()
    const lockedUrl = managedStatus?.settings.proxyUrl
    const candidates = await detectLocalProxyCandidates().catch(() => [])
    const probeCandidates = resolveProbeCandidates(candidates, strictProxy, lockedUrl)
    const proxyControllerState = await getProxyControllerClient()
      .getState()
      .catch(() => null)
    const cachedEgress = ensureMonitor().getSnapshot().egress
    const settings = managedStatus?.settings
    const claudeGuardEnabled = settings
      ? settings.claudeProxy.mode !== 'direct' &&
        settings.claudeProxy.mode !== 'inherit' &&
        settings.claudeProcessGuard !== false
      : true
    const quicDisabledInApp = Boolean(
      managedStatus?.protectionActive ||
      (settings && (settings.claudeProxy.mode === 'auto' || settings.claudeProxy.mode === 'proxy'))
    )
    return runNetworkDeepAudit({
      proxyCandidates: probeCandidates,
      cachedEgress,
      proxyControllerState,
      strictProxyEnabled: settings?.strictProxy === true,
      claudeGuardEnabled,
      encryptedDnsEnabled: settings?.claudeEncryptedDnsFallback !== false,
      telemetryBlockEnabled: settings?.claudeTelemetryBlock !== false,
      quicDisabledInApp,
      webrtcNonProxiedUdpDisabled: quicDisabledInApp
    })
  }
  ipcMain.handle('networkMonitor:runDeepAudit', () => executeDeepAudit())
  ipcMain.handle('networkMonitor:optimizeDeepAudit', () => {
    const managed = getManagedNetworkIfConfigured()
    const controller = getProxyControllerClient()
    return optimizeNetworkFromDeepAudit({
      runAudit: executeDeepAudit,
      getManagedNetworkState: () => {
        const snap = managed?.settingsSnapshot()
        return snap
          ? {
              settings: snap.settings,
              revision: snap.revision,
              protectionActive: snap.protectionActive
            }
          : null
      },
      saveManagedNetworkSettings: managed
        ? async (nextState) => {
            const saved = await managed.saveSettings(nextState)
            syncMainProcessNetworkCapture()
            void ensureElectronProxyFromEnvironment({ force: true }).catch(() => {})
            return {
              settings: saved.settings,
              revision: saved.revision,
              protectionActive: saved.protectionActive
            }
          }
        : undefined,
      probeLocalProxyUrl: async () => {
        const systemHttp = await detectSystemHttpProxy().catch(() => null)
        if (systemHttp) {
          return systemHttp
        }
        const candidates = await detectLocalProxyCandidates().catch(() => [])
        return primaryProxyUrlForCandidates(candidates)
      },
      isProxyReachable: async (url) => (await probeTcpProxyEndpoint(url, 800)).reachable,
      getProxyControllerState: () => controller.getState(),
      pinProxyNode: (req) => controller.pinNodeDetailed(req),
      findFastestSafeNode: (opts) => findFastestSafeProxyNode(opts),
      disconnectClaudeConnections: (reason) => {
        managed?.disconnectClaudeConnections(reason)
      },
      trustClaudeEgress: managed
        ? async () => {
            await managed.trustClaudeProxyEgress()
          }
        : undefined,
      refreshMonitorEgress: async () => {
        await ensureMonitor().refreshEgress()
      }
    })
  })
  ipcMain.handle('networkMonitor:getProxyControllerState', () =>
    getProxyControllerClient().getState()
  )
  ipcMain.handle('networkMonitor:pinProxyNode', async (_event, rawRequest?: unknown) => {
    const request = parsePinProxyNodeRequest(rawRequest)
    const { state: next, changed } = await getProxyControllerClient().pinNodeDetailed(request)
    if (changed) {
      getManagedNetworkIfConfigured()?.disconnectClaudeConnections('PROXY_NODE_PINNED')
      void ensureMonitor()
        .refreshEgress()
        .catch(() => {})
    }
    return next
  })
  ipcMain.on('networkMonitor:setActive', (event, active: boolean) => {
    const sender = event.sender
    liveContents.delete(sender)
    if (active) {
      if (sender.isDestroyed()) {
        if (liveContents.size === 0) {
          getOrCreateNetworkMonitorService().setActive(false)
        }
        return
      }
      liveContents.add(sender)
      if (!watchedContents.has(sender)) {
        watchedContents.add(sender)
        sender.once('destroyed', () => {
          liveContents.delete(sender)
          if (liveContents.size === 0) {
            getOrCreateNetworkMonitorService().setActive(false)
          }
        })
      }
      ensureMonitor().setActive(true)
      if (!sender.isDestroyed()) {
        sender.send('networkMonitor:update', ensureMonitor().getSnapshot())
      }
      return
    }
    if (liveContents.size === 0) {
      getOrCreateNetworkMonitorService().setActive(false)
    }
  })
}

export function resetNetworkMonitorForTests(): void {
  liveContents.clear()
  resetNetworkMonitorTapForTests()
  resetProxyControllerClientForTests()
}

export type { NetworkMonitorSnapshot }
