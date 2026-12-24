import { useEffect } from 'react'
import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import type {
  ShieldEnvironmentSwitchSummary,
  ShieldSnapshot as SharedShieldSnapshot
} from '../../../../../../shared/security/shield-types'
import { adaptShieldSnapshot, isSharedShieldApi } from './shield-panel-backend-adapter'
import { readShieldApi } from './shield-panel-api-dispatch'
import type { ShieldEngineId, ShieldSnapshot, ShieldTier } from './shield-panel-types'

export type ShieldSnapshotSyncPayload = SharedShieldSnapshot | ShieldSnapshot

type ShieldSnapshotSyncListener = (snapshot: ShieldSnapshotSyncPayload) => void

const listeners = new Set<ShieldSnapshotSyncListener>()

/** Subscribe to instant same-window shield snapshot updates across composer & network panel. */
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

export function isSharedIsolationEnabled(snapshot: ShieldSnapshotSyncPayload): boolean {
  if ('account' in snapshot && 'checks' in snapshot) {
    return snapshot.settings.tier === 'container'
  }
  return snapshot.settings.isolationTier === 'vm-isolation' && snapshot.settings.enabled !== false
}

export function showShieldEnvironmentSwitchToast(input: {
  prevTier?: ShieldTier
  nextTier?: ShieldTier
  environmentSwitch?: ShieldEnvironmentSwitchSummary
}): void {
  const { prevTier, nextTier, environmentSwitch } = input
  const hostMessage = translate(
    'components.native-chat.composer.shield.switchToHostToast',
    '已切回本机运行，当前会话将在下条消息生效'
  )
  const hostDeferredMessage = translate(
    'components.native-chat.composer.shield.switchToHostDeferredToast',
    '已切回本机运行，进行中的对话结束后将自动切回，其余会话将在下条消息生效'
  )
  const containerMessage = translate(
    'components.native-chat.composer.shield.switchToContainerToast',
    '已开启完全隔离，当前会话将在下条消息生效'
  )
  const containerDeferredMessage = translate(
    'components.native-chat.composer.shield.switchToContainerDeferredToast',
    '已开启完全隔离，进行中的对话结束后将自动切换，其余会话将在下条消息生效'
  )
  if (environmentSwitch) {
    if (environmentSwitch.target === 'host') {
      toast.info(environmentSwitch.deferredCount > 0 ? hostDeferredMessage : hostMessage)
      return
    }
    toast.info(environmentSwitch.deferredCount > 0 ? containerDeferredMessage : containerMessage)
    return
  }
  if (!prevTier || !nextTier || prevTier === nextTier) {
    return
  }
  if (prevTier === 'container' && nextTier !== 'container') {
    toast.info(hostMessage)
  } else if (prevTier !== 'container' && nextTier === 'container') {
    toast.info(containerMessage)
  }
}
