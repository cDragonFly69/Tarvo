import type { ShieldVmSetupProgress } from '../../../../../../shared/security/shield-types'
import { launchShieldVmAppViaApi, setupShieldVmIsolationViaApi } from './shield-panel-api-dispatch'
import { adaptShieldSnapshot } from './shield-panel-backend-adapter'
import type { ShieldEngineId, ShieldSnapshot } from './shield-panel-types'
import { shieldVmLaunchStatusNotice } from './shield-vm-setup-card-model'
import { failedShieldVmSetupProgress } from './shield-vm-setup-progress'
import type { ShieldApiSource } from './shield-vm-setup-polling'

export type ShieldVmSetupFlowContext = {
  shieldApi: ShieldApiSource
  engine: ShieldEngineId
  snapshot: ShieldSnapshot
  commitSnapshot: (updater: ShieldSnapshot | ((prev: ShieldSnapshot) => ShieldSnapshot)) => void
  setVmSetupProgress: (progress: ShieldVmSetupProgress | null) => void
  setActionNotice: (notice: string | null) => void
  vmReprobeTimerRef: { current: ReturnType<typeof setTimeout> | null }
  probeHealth: () => Promise<void>
  refresh: () => Promise<void>
  gen: number
  isCurrent: (gen: number) => boolean
  startVmSetupPolling: (shieldApi: ShieldApiSource) => void
  stopVmSetupPolling: () => void
  applyFrame: (progress: ShieldVmSetupProgress) => void
}

/** Runs one one-click setup attempt; a superseded generation returns without touching UI state. */
export async function runShieldVmSetupFlow(
  ctx: ShieldVmSetupFlowContext,
  retryNonce: number
): Promise<void> {
  const {
    shieldApi,
    engine,
    snapshot,
    commitSnapshot,
    setVmSetupProgress,
    setActionNotice,
    vmReprobeTimerRef,
    probeHealth,
    refresh,
    gen,
    isCurrent,
    startVmSetupPolling,
    stopVmSetupPolling,
    applyFrame
  } = ctx
  const appName = snapshot.vmRuntime?.installedAppName

  if (
    'setupShieldVmIsolation' in shieldApi &&
    typeof shieldApi.setupShieldVmIsolation === 'function'
  ) {
    const setupPromise = setupShieldVmIsolationViaApi(shieldApi, engine, snapshot.account.id)
    setupPromise.catch(() => {})
    startVmSetupPolling(shieldApi)
    try {
      const finalProgress = await setupPromise
      if (!isCurrent(gen)) {
        return
      }
      if (!finalProgress) {
        stopVmSetupPolling()
        setVmSetupProgress(null)
        void refresh()
        return
      }
      if (finalProgress.snapshot) {
        commitSnapshot(adaptShieldSnapshot(engine, finalProgress.snapshot))
      }
      applyFrame(finalProgress)
      return
    } catch (cause: unknown) {
      if (!isCurrent(gen)) {
        return
      }
      stopVmSetupPolling()
      setVmSetupProgress(failedShieldVmSetupProgress(cause, `failed-${retryNonce}`, appName))
      void refresh()
      return
    }
  }

  const result = await launchShieldVmAppViaApi(shieldApi, snapshot)
  if (!isCurrent(gen)) {
    return
  }
  commitSnapshot((prev) => ({ ...prev, vmRuntime: result.vmRuntime ?? prev.vmRuntime }))
  if (!result.ok) {
    setVmSetupProgress(failedShieldVmSetupProgress(result.message, `failed-${retryNonce}`, appName))
    return
  }
  setVmSetupProgress(null)
  setActionNotice(shieldVmLaunchStatusNotice(result.message))
  if (vmReprobeTimerRef.current) {
    clearTimeout(vmReprobeTimerRef.current)
  }
  vmReprobeTimerRef.current = setTimeout(() => {
    vmReprobeTimerRef.current = null
    if (isCurrent(gen)) {
      void probeHealth()
    }
  }, 3500)
}
