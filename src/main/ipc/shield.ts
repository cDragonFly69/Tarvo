import { app, BrowserWindow, ipcMain, shell } from 'electron'
import { autoConfigureShieldProxy, launchLocalVmApp } from '../security/shield/shield-auto-detect'
import {
  getShieldVmSetupProgress,
  setupShieldVmIsolation
} from '../security/shield/vm/shield-vm-app-launch'
import {
  probeShieldVmRuntime,
  bootstrapShieldVm
} from '../security/shield/vm/shield-vm-runtime-probe'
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
import {
  bumpShieldIsolationGeneration,
  currentShieldIsolationGeneration
} from '../security/shield/shield-isolation-generation'
import { getStructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { releaseIdleChatsOnShieldModeChange } from '../native-chat/agent-session-wire/host/structured-agent-session-shield-switch'
import {
  cancelVmMemoryReclaim,
  handleShieldIsolationTransition,
  readVmMemoryReclaim,
  reclaimShieldVmOnQuit,
  reclaimVmMemoryNow,
  setShieldVmReclaimListener,
  wasShieldVmLaunchedByTavro
} from '../security/shield/vm/shield-vm-lifecycle'

function resolveStore(userDataDir?: string) {
  return (
    getShieldSettingsStore() ?? configureShieldSettingsStore(userDataDir ?? app.getPath('userData'))
  )
}

function withVmMemoryReclaim(snapshot: ShieldSnapshot): ShieldSnapshot {
  return { ...snapshot, vmMemoryReclaim: readVmMemoryReclaim() }
}

function broadcastShieldSnapshot(snapshot: ShieldSnapshot): ShieldSnapshot {
  const enriched = withVmMemoryReclaim(snapshot)
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) {
      win.webContents.send('shield:snapshotChanged', enriched)
    }
  }
  return enriched
}

/** Shared post-mutation hook: bumps isolation generation, recycles idle sessions when mode
 *  changes, attaches `environmentSwitch`, and broadcasts the updated snapshot to all windows. */
async function syncSessionsAndBroadcast(
  before: ShieldSettings,
  snapshot: ShieldSnapshot
): Promise<ShieldSnapshot> {
  const beforeVm = before.enabled && before.isolationTier === 'vm-isolation'
  const afterVm = snapshot.settings.enabled && snapshot.settings.isolationTier === 'vm-isolation'
  const modeChanged =
    before.enabled !== snapshot.settings.enabled ||
    before.isolationTier !== snapshot.settings.isolationTier
  let enriched = snapshot
  if (modeChanged) {
    const generation = bumpShieldIsolationGeneration()
    const switchSummary = await releaseIdleChatsOnShieldModeChange(
      getStructuredAgentSessionHost(),
      () => currentShieldIsolationGeneration() === generation
    )
    if (beforeVm !== afterVm) {
      enriched = {
        ...snapshot,
        environmentSwitch: {
          target: afterVm ? 'container' : 'host',
          recycledCount: switchSummary.recycledCount,
          deferredCount: switchSummary.deferredCount
        }
      }
    }
    await handleShieldIsolationTransition({
      before,
      after: snapshot.settings,
      deferredSessions: switchSummary.deferredCount
    })
  } else if (snapshot.settings.autoStopVmOnClose === false && before.autoStopVmOnClose !== false) {
    cancelVmMemoryReclaim()
  }
  return broadcastShieldSnapshot(enriched)
}

export function registerShieldHandlers(userDataDir?: string): void {
  const store = resolveStore(userDataDir)
  setShieldVmReclaimListener(() => {
    void store
      .getSnapshot()
      .then((snapshot) => broadcastShieldSnapshot(snapshot))
      .catch(() => undefined)
  })
  app.once('will-quit', () => {
    void (async () => {
      const settings = await store.load().catch(() => null)
      await reclaimShieldVmOnQuit({
        autoStop: settings?.autoStopVmOnClose !== false,
        launchedByTavro: wasShieldVmLaunchedByTavro()
      })
    })().catch(() => undefined)
  })
  ipcMain.handle('shield:probeVmRuntime', () => probeShieldVmRuntime())
  ipcMain.handle('shield:bootstrapVm', () => bootstrapShieldVm())
  ipcMain.handle(
    'shield:autoConfigureProxy',
    async (_event, params?: { agent?: string; accountKey?: string }) => {
      const before = await store.load()
      const result = await autoConfigureShieldProxy(store, params)
      result.snapshot = await syncSessionsAndBroadcast(before, result.snapshot)
      return result
    }
  )
  ipcMain.handle('shield:launchVmApp', () => {
    cancelVmMemoryReclaim()
    return launchLocalVmApp()
  })
  ipcMain.handle(
    'shield:setupVmIsolation',
    async (_event, params?: { agent?: string; accountKey?: string }) => {
      cancelVmMemoryReclaim()
      const before = await store.load()
      const progress = await setupShieldVmIsolation(store, params)
      if (progress.snapshot) {
        progress.snapshot = await syncSessionsAndBroadcast(before, progress.snapshot)
      }
      return progress
    }
  )
  ipcMain.handle('shield:getVmSetupProgress', () => getShieldVmSetupProgress())
  ipcMain.handle('shield:openVmInstallPage', async () => {
    const url = 'https://orbstack.dev/download'
    await shell.openExternal(url)
    return { ok: true, url }
  })

  ipcMain.handle(
    'shield:getSnapshot',
    async (_event, params?: { agent?: string; accountKey?: string }) =>
      withVmMemoryReclaim(await store.getSnapshot(params))
  )
  ipcMain.handle('shield:reclaimVmMemory', async () => {
    await reclaimVmMemoryNow()
    return broadcastShieldSnapshot(await store.getSnapshot())
  })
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
