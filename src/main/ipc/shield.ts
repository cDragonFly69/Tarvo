import { app, BrowserWindow, ipcMain } from 'electron'
import { autoConfigureShieldProxy } from '../security/shield/shield-auto-detect'
import type {
  ShieldAccountBinding,
  ShieldAccountTarget,
  ShieldProxyNode,
  ShieldSettings,
  ShieldSnapshot
} from '../../shared/security/shield-types'
import {
  configureShieldSettingsStore,
  getShieldSettingsStore
} from '../security/shield/shield-settings-store'
import { setShieldSnapshotBroadcastListener } from '../security/shield/shield-loopback-sync'
import {
  bumpShieldIsolationGeneration,
  currentShieldIsolationGeneration
} from '../security/shield/shield-isolation-generation'
import { getStructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { releaseIdleChatsOnShieldModeChange } from '../native-chat/agent-session-wire/host/structured-agent-session-shield-switch'

function resolveStore(userDataDir?: string) {
  return (
    getShieldSettingsStore() ?? configureShieldSettingsStore(userDataDir ?? app.getPath('userData'))
  )
}

export function broadcastShieldSnapshot(snapshot: ShieldSnapshot): ShieldSnapshot {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) {
      win.webContents.send('shield:snapshotChanged', snapshot)
    }
  }
  return snapshot
}

/** Shared post-mutation hook: bumps isolation generation, recycles idle sessions when mode
 *  changes, and broadcasts the updated snapshot to all windows. */
async function syncSessionsAndBroadcast(
  before: ShieldSettings,
  snapshot: ShieldSnapshot
): Promise<ShieldSnapshot> {
  const modeChanged =
    before.enabled !== snapshot.settings.enabled ||
    before.isolationTier !== snapshot.settings.isolationTier
  if (modeChanged) {
    const generation = bumpShieldIsolationGeneration()
    await releaseIdleChatsOnShieldModeChange(
      getStructuredAgentSessionHost(),
      () => currentShieldIsolationGeneration() === generation
    )
  }
  return broadcastShieldSnapshot(snapshot)
}

export function registerShieldHandlers(userDataDir?: string): void {
  const store = resolveStore(userDataDir)
  setShieldSnapshotBroadcastListener((snapshot) => {
    broadcastShieldSnapshot(snapshot)
  })
  ipcMain.handle(
    'shield:autoConfigureProxy',
    async (_event, params?: { agent?: string; accountKey?: string }) => {
      const before = await store.load()
      const result = await autoConfigureShieldProxy(store, params)
      result.snapshot = await syncSessionsAndBroadcast(before, result.snapshot)
      return result
    }
  )
  ipcMain.handle(
    'shield:getSnapshot',
    async (_event, params?: { agent?: string; accountKey?: string }) => store.getSnapshot(params)
  )
  ipcMain.handle('shield:updateSettings', async (_event, patch: Partial<ShieldSettings>) => {
    const before = await store.load()
    const snapshot = await store.updateSettings(patch)
    return syncSessionsAndBroadcast(before, snapshot)
  })
  ipcMain.handle('shield:upsertNode', async (_event, node: ShieldProxyNode) =>
    broadcastShieldSnapshot(await store.upsertNode(node))
  )
  ipcMain.handle('shield:deleteNode', async (_event, nodeId: string) =>
    broadcastShieldSnapshot(await store.deleteNode(nodeId))
  )
  ipcMain.handle('shield:testNode', (_event, nodeId: string) => store.testNode(nodeId))
  ipcMain.handle('shield:bindAccount', async (_event, binding: ShieldAccountBinding) =>
    broadcastShieldSnapshot(await store.bindAccount(binding))
  )
  ipcMain.handle('shield:clearTrustedExit', async (_event, target: ShieldAccountTarget) =>
    broadcastShieldSnapshot(await store.clearTrustedExit(target))
  )
  ipcMain.handle(
    'shield:probeHealth',
    (_event, params?: { agent?: string; accountKey?: string; forceRefresh?: boolean }) =>
      store.probeHealth(params)
  )
  ipcMain.handle('shield:exportRedactedReport', () => store.exportRedactedReport())
}
