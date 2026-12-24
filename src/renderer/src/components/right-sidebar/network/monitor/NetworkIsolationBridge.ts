import type { ShieldApi, ShieldSnapshot } from '../../../../../../shared/security/shield-types'
import { notifyShieldSnapshotSync } from '../../../native-chat/composer/shield/shield-snapshot-sync'

export type IsolationToggleResult = { enabled: boolean; ok: boolean; snapshot?: ShieldSnapshot }

/** Shared window.api.shield, or undefined when the host exposes no shield IPC (plain web). */
export function readIsolationBridge(): ShieldApi | undefined {
  const api = (globalThis as { window?: { api?: { shield?: ShieldApi } } }).window?.api
  return api?.shield && typeof api.shield.getShieldSnapshot === 'function' ? api.shield : undefined
}

export function readIsolationEnabled(api: ShieldApi): Promise<boolean> {
  return api.getShieldSnapshot().then((snap) => {
    const { enabled, isolationTier } = snap.settings
    return isolationTier === 'vm-isolation' && enabled !== false
  })
}

export function writeIsolationEnabled(
  api: ShieldApi,
  enabled: boolean
): Promise<IsolationToggleResult> {
  const patch = enabled
    ? { enabled: true, isolationTier: 'vm-isolation' as const }
    : { enabled: false, isolationTier: 'off' as const }
  return api.updateShieldSettings(patch).then((snap) => {
    // Trust the store's saved snapshot, not the click, so a rejected write never shows as on.
    const saved = snap?.settings
    const stored = saved
      ? saved.isolationTier === 'vm-isolation' && saved.enabled !== false
      : enabled
    if (snap) {
      notifyShieldSnapshotSync(snap)
    }
    return { enabled: stored, ok: stored === enabled, ...(snap ? { snapshot: snap } : {}) }
  })
}
