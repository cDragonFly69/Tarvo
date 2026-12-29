import { useEffect } from 'react'
import type { ShieldSnapshot as SharedShieldSnapshot } from '../../../../../../shared/security/shield-types'
import { adaptShieldSnapshot, isSharedShieldApi } from './shield-panel-backend-adapter'
import { readShieldApi } from './shield-panel-api-dispatch'
import type { ShieldEngineId, ShieldSnapshot } from './shield-panel-types'

export type ShieldSnapshotSyncPayload = SharedShieldSnapshot | ShieldSnapshot

type ShieldSnapshotSyncListener = (snapshot: ShieldSnapshotSyncPayload) => void

const listeners = new Set<ShieldSnapshotSyncListener>()

/** Subscribe to instant same-window shield snapshot updates across composer components. */
export function subscribeShieldSnapshotSync(listener: ShieldSnapshotSyncListener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function notifyShieldSnapshotSync(snapshot: ShieldSnapshotSyncPayload): void {
  for (const listener of listeners) {
    listener(snapshot)
  }
}

export function useShieldExternalSnapshotSync(
  engine: ShieldEngineId,
  commitSnapshot: (snapshot: ShieldSnapshot) => void
): void {
  useEffect(() => {
    const applyExternal = (raw: ShieldSnapshotSyncPayload): void => {
      commitSnapshot(adaptShieldSnapshot(engine, raw))
    }
    const unsubLocal = subscribeShieldSnapshotSync(applyExternal)
    const shieldApi = readShieldApi()
    const unsubIpc =
      shieldApi && isSharedShieldApi(shieldApi) && shieldApi.onShieldSnapshotChange
        ? shieldApi.onShieldSnapshotChange(applyExternal)
        : undefined
    return () => {
      unsubLocal()
      unsubIpc?.()
    }
  }, [commitSnapshot, engine])
}
