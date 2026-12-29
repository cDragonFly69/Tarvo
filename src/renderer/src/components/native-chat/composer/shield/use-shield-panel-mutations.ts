import { useCallback, type MutableRefObject } from 'react'
import {
  bindShieldAccountViaApi,
  clearTrustedExitViaApi,
  deleteShieldNodeViaApi,
  exportShieldReportViaApi,
  readShieldApi,
  updateShieldSettingsViaApi,
  upsertShieldNodeViaApi
} from './shield-panel-api-dispatch'
import { notifyShieldSnapshotSync } from './shield-snapshot-sync'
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
import { buildRedactedDiagnosticReport } from './shield-panel-view-model'

type CommitSnapshot = (updater: ShieldSnapshot | ((prev: ShieldSnapshot) => ShieldSnapshot)) => void

type UseShieldPanelMutationsParams = {
  engine: ShieldEngineId
  snapshot: ShieldSnapshot
  snapshotRef: MutableRefObject<ShieldSnapshot>
  commitSnapshot: CommitSnapshot
  runMutation: (task: () => Promise<void>) => Promise<void>
  setActionNotice: (notice: string | null) => void
}

export function useShieldPanelMutations({
  engine,
  snapshot,
  snapshotRef,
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
} {
  const updateSettings = useCallback(
    async (patch: Partial<ShieldSettings>): Promise<boolean> => {
      let enabled = false
      await runMutation(async () => {
        setActionNotice(null)
        const shieldApi = readShieldApi()
        const next = shieldApi
          ? await updateShieldSettingsViaApi(shieldApi, engine, patch)
          : applyFallbackSettings(snapshotRef.current, patch)
        commitSnapshot(next)
        notifyShieldSnapshotSync(next)
        enabled = next.settings.tier !== 'off'
      })
      return enabled
    },
    [commitSnapshot, engine, runMutation, setActionNotice, snapshotRef]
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

  return {
    updateSettings,
    upsertNode,
    deleteNode,
    bindAccount,
    trustNewExit,
    exportReport
  }
}
