import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  bindShieldAccountViaApi,
  clearTrustedExitViaApi,
  deleteShieldNodeViaApi,
  exportShieldReportViaApi,
  fetchShieldSnapshotViaApi,
  probeShieldHealthViaApi,
  readManagedNetworkApi,
  readShieldApi,
  updateSettingsAndMaybeAutoDetectViaApi,
  upsertShieldNodeViaApi
} from './shield-panel-api-dispatch'
import {
  notifyShieldSnapshotSync,
  showShieldEnvironmentSwitchToast,
  useShieldExternalSnapshotSync
} from './shield-snapshot-sync'
import { useShieldAutoActions } from './use-shield-auto-actions'
import { useShieldVmRuntimePolling } from './use-shield-vm-runtime-polling'
import {
  applyFallbackDeleteNode,
  applyFallbackSettings,
  applyFallbackUpsertNode
} from './shield-panel-fallback-state'
import type {
  ShieldEngineId,
  ShieldNodeInput,
  ShieldSettings,
  ShieldSnapshot,
  UseTavroShieldPanelResult
} from './shield-panel-types'
import {
  buildRedactedDiagnosticReport,
  createFallbackShieldSnapshot,
  deriveShieldChipState,
  toPlainShieldUiError
} from './shield-panel-view-model'

export type { UseTavroShieldPanelResult } from './shield-panel-types'

export function useTavroShieldPanel(
  engine: ShieldEngineId,
  open: boolean
): UseTavroShieldPanelResult {
  const [snapshot, setSnapshot] = useState<ShieldSnapshot>(() =>
    createFallbackShieldSnapshot(engine, null, null)
  )
  const [loading, setLoading] = useState(false)
  const [probing, setProbing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [isFallbackMode, setIsFallbackMode] = useState(() => !readShieldApi())
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const snapshotRef = useRef(snapshot)
  snapshotRef.current = snapshot

  const commitSnapshot = useCallback(
    (updater: ShieldSnapshot | ((prev: ShieldSnapshot) => ShieldSnapshot)) => {
      if (mountedRef.current) {
        setSnapshot(updater)
      }
    },
    []
  )

  const runMutation = useCallback(
    async (
      task: () => Promise<void>,
      setBusy: (busy: boolean) => void = setSaving
    ): Promise<void> => {
      setBusy(true)
      setError(null)
      try {
        await task()
      } catch (cause: unknown) {
        if (mountedRef.current) {
          setError(toPlainShieldUiError(cause, '操作未能完成，请稍后重试。'))
        }
      } finally {
        if (mountedRef.current) {
          setBusy(false)
        }
      }
    },
    []
  )

  const loadSnapshot = useCallback(
    () =>
      runMutation(async () => {
        const shieldApi = readShieldApi()
        setIsFallbackMode(!shieldApi)
        if (shieldApi) {
          commitSnapshot(await fetchShieldSnapshotViaApi(shieldApi, engine))
          return
        }
        const managedApi = readManagedNetworkApi()
        if (managedApi) {
          const [status, health] = await Promise.all([managedApi.get(), managedApi.healthCheck()])
          commitSnapshot(createFallbackShieldSnapshot(engine, status, health))
          return
        }
        commitSnapshot((prev) =>
          prev.engine === engine ? prev : createFallbackShieldSnapshot(engine, null, null)
        )
      }, setLoading),
    [commitSnapshot, engine, runMutation]
  )

  const initialLoadRef = useRef(false)
  useEffect(() => {
    if (open || !initialLoadRef.current) {
      initialLoadRef.current = true
      void loadSnapshot()
    }
  }, [open, loadSnapshot])

  useShieldExternalSnapshotSync(engine, commitSnapshot)

  const probeHealth = useCallback(
    () =>
      runMutation(async () => {
        const shieldApi = readShieldApi()
        if (shieldApi) {
          commitSnapshot(await probeShieldHealthViaApi(shieldApi, engine, snapshotRef.current))
          return
        }
        const managedApi = readManagedNetworkApi()
        if (managedApi) {
          const [status, health] = await Promise.all([managedApi.get(), managedApi.healthCheck()])
          commitSnapshot(createFallbackShieldSnapshot(engine, status, health))
          return
        }
        commitSnapshot((prev) => ({ ...prev, lastProbedAt: Date.now() }))
      }, setProbing),
    [commitSnapshot, engine, runMutation]
  )

  const {
    autoConfiguring,
    launchingVm,
    vmSetupProgress,
    testingNodeId,
    actionNotice,
    setActionNotice,
    syncVmSetupProgress,
    autoConfigureProxy,
    launchVmApp,
    openVmInstallPage,
    switchToStandardAndAutoConfigure,
    testNode
  } = useShieldAutoActions({
    engine,
    snapshot,
    commitSnapshot,
    runMutation,
    setError,
    probeHealth,
    refreshPanel: loadSnapshot
  })

  useShieldVmRuntimePolling({
    open,
    tier: snapshot.settings.tier,
    vmAvailable: Boolean(snapshot.vmRuntime?.available),
    vmSetupProgress,
    mountedRef,
    commitSnapshot,
    probeHealth,
    syncVmSetupProgress
  })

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
    [commitSnapshot, engine, runMutation, setActionNotice, snapshot.nodes.length]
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

  const chipState = useMemo(() => deriveShieldChipState(snapshot), [snapshot])

  return {
    snapshot,
    chipTone: chipState.tone,
    isStale: chipState.isStale,
    loading,
    probing,
    saving,
    autoConfiguring,
    launchingVm,
    vmSetupProgress,
    testingNodeId,
    error,
    actionNotice,
    isFallbackMode,
    reload: loadSnapshot,
    probeHealth,
    updateSettings,
    autoConfigureProxy,
    launchVmApp,
    setupVmIsolation: launchVmApp,
    openVmInstallPage,
    openOrbStackDownload: openVmInstallPage,
    switchToStandardAndAutoConfigure,
    upsertNode,
    deleteNode,
    testNode,
    bindAccount,
    trustNewExit,
    exportReport
  }
}
