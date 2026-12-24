import { useCallback, type MutableRefObject } from 'react'
import {
  bindShieldAccountViaApi,
  clearTrustedExitViaApi,
  deleteShieldNodeViaApi,
  exportShieldReportViaApi,
  readShieldApi,
  updateSettingsAndMaybeAutoDetectViaApi,
  upsertShieldNodeViaApi
} from './shield-panel-api-dispatch'
import { notifyShieldSnapshotSync, showShieldEnvironmentSwitchToast } from './shield-snapshot-sync'
import {
  applyFallbackDeleteNode,
  applyFallbackSettings,
  applyFallbackUpsertNode
} from './shield-panel-fallback-state'
import type {
  ShieldEngineId,
  ShieldNodeInput,
  ShieldSettings,
  ShieldSnapshot
} from './shield-panel-types'
import { adaptShieldSnapshot } from './shield-panel-backend-adapter'
import { buildRedactedDiagnosticReport } from './shield-panel-view-model'

type CommitSnapshot = (updater: ShieldSnapshot | ((prev: ShieldSnapshot) => ShieldSnapshot)) => void

type UseShieldPanelMutationsParams = {
  engine: ShieldEngineId
  snapshot: ShieldSnapshot
  snapshotRef: MutableRefObject<ShieldSnapshot>
  mountedRef: MutableRefObject<boolean>
  commitSnapshot: CommitSnapshot
  runMutation: (task: () => Promise<void>) => Promise<void>
  setActionNotice: (notice: string | null) => void
}

/** Settings, node, and memory-reclaim writes for the shield panel. */
export function useShieldPanelMutations({
  engine,
  snapshot,
  snapshotRef,
  mountedRef,
  commitSnapshot,
  runMutation,
  setActionNotice
}: UseShieldPanelMutationsParams): {
  updateSettings: (patch: Partial<ShieldSettings>) => Promise<boolean>
  upsertNode: (node: ShieldNodeInput) => Promise<void>
  deleteNode: (nodeId: string) => Promise<void>
  bindAccount: (proxyNodeId: string | null) => Promise<void>
  trustNewExit: () => Promise<void>
  exportReport: () => Promise<string>
  reclaimVmMemory: () => Promise<void>
} {
  const updateSettings = useCallback(
    async (patch: Partial<ShieldSettings>): Promise<boolean> => {
      let savedContainer = false
      await runMutation(async () => {
        setActionNotice(null)
        const prevTier = snapshotRef.current.settings.tier
        const shouldAutoDetect =
          prevTier === 'off' && patch.tier === 'standard' && snapshot.nodes.length === 0
        const shieldApi = readShieldApi()
        const { snapshot: next, notice } = shieldApi
          ? await updateSettingsAndMaybeAutoDetectViaApi(shieldApi, engine, patch, shouldAutoDetect)
          : { snapshot: applyFallbackSettings(snapshotRef.current, patch), notice: undefined }
        commitSnapshot(next)
        notifyShieldSnapshotSync(next)
        showShieldEnvironmentSwitchToast({
          prevTier,
          nextTier: next.settings.tier,
          environmentSwitch: next.environmentSwitch
        })
        if (notice && mountedRef.current) {
          setActionNotice(notice)
        }
        savedContainer = next.settings.tier === 'container'
      })
      return savedContainer
    },
    [
      commitSnapshot,
      engine,
      mountedRef,
      runMutation,
      setActionNotice,
      snapshot.nodes.length,
      snapshotRef
    ]
  )

  const upsertNode = useCallback(
    (node: ShieldNodeInput) =>
      runMutation(async () => {
        const shieldApi = readShieldApi()
        commitSnapshot(
          shieldApi
            ? await upsertShieldNodeViaApi(shieldApi, engine, node)
            : (prev) => applyFallbackUpsertNode(prev, node)
        )
      }),
    [commitSnapshot, engine, runMutation]
  )

  const deleteNode = useCallback(
    (nodeId: string) =>
      runMutation(async () => {
        const shieldApi = readShieldApi()
        commitSnapshot(
          shieldApi
            ? await deleteShieldNodeViaApi(shieldApi, engine, nodeId)
            : (prev) => applyFallbackDeleteNode(prev, nodeId)
        )
      }),
    [commitSnapshot, engine, runMutation]
  )

  const bindAccount = useCallback(
    (proxyNodeId: string | null) =>
      runMutation(async () => {
        const shieldApi = readShieldApi()
        commitSnapshot(
          shieldApi
            ? await bindShieldAccountViaApi(
                shieldApi,
                engine,
                snapshot.account.id,
                proxyNodeId,
                snapshot
              )
            : (prev) => ({ ...prev, account: { ...prev.account, boundNodeId: proxyNodeId } })
        )
      }),
    [commitSnapshot, engine, runMutation, snapshot]
  )

  const trustNewExit = useCallback(
    () =>
      runMutation(async () => {
        const shieldApi = readShieldApi()
        commitSnapshot(
          shieldApi
            ? await clearTrustedExitViaApi(shieldApi, engine, snapshot.account.id, snapshot)
            : (prev) => ({
                ...prev,
                trustedExit: prev.exit,
                driftDetected: false,
                account: { ...prev.account, trustedExit: prev.exit }
              })
        )
      }),
    [commitSnapshot, engine, runMutation, snapshot]
  )

  const exportReport = useCallback(async (): Promise<string> => {
    const shieldApi = readShieldApi()
    if (shieldApi) {
      try {
        const report = await exportShieldReportViaApi(shieldApi, engine)
        if (report.trim()) {
          return report
        }
      } catch {
        // Fall through to local redacted report generator
      }
    }
    return buildRedactedDiagnosticReport(snapshot)
  }, [engine, snapshot])

  const reclaimVmMemory = useCallback(
    () =>
      runMutation(async () => {
        const shieldApi = readShieldApi()
        if (!shieldApi?.reclaimShieldVmMemory) {
          return
        }
        const raw = await shieldApi.reclaimShieldVmMemory()
        commitSnapshot(adaptShieldSnapshot(engine, raw))
        notifyShieldSnapshotSync(raw)
      }),
    [commitSnapshot, engine, runMutation]
  )

  return {
    updateSettings,
    upsertNode,
    deleteNode,
    bindAccount,
    trustNewExit,
    exportReport,
    reclaimVmMemory
  }
}
