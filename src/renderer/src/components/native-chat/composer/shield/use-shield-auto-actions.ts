import { useCallback, useEffect, useRef, useState } from 'react'
import { useLatestHandler } from '@/lib/use-latest-handler'
import type { ShieldVmSetupProgress } from '../../../../../../shared/security/shield-types'
import {
  autoConfigureShieldProxyViaApi,
  getShieldVmSetupProgressViaApi,
  openShieldVmDownloadPage,
  openShieldVmInstallPageViaApi,
  readShieldApi,
  updateSettingsAndMaybeAutoDetectViaApi
} from './shield-panel-api-dispatch'
import { adaptSharedNodeTestResult } from './shield-panel-backend-adapter'
import { applyFallbackSettings } from './shield-panel-fallback-state'
import type { ShieldEngineId, ShieldNodeTestResult, ShieldSnapshot } from './shield-panel-types'
import { toPlainShieldUiError } from './shield-panel-view-model'
import { runShieldVmSetupFlow } from './shield-vm-setup-flow'
import {
  applyShieldVmSetupProgress,
  judgeShieldVmSetupFrame,
  pendingVmSetupProgress
} from './shield-vm-setup-progress'
import { startVmSetupProgressPolling, type ShieldApiSource } from './shield-vm-setup-polling'

type UseShieldAutoActionsParams = {
  engine: ShieldEngineId
  snapshot: ShieldSnapshot
  commitSnapshot: (updater: ShieldSnapshot | ((prev: ShieldSnapshot) => ShieldSnapshot)) => void
  runMutation: (task: () => Promise<void>, setBusy?: (busy: boolean) => void) => Promise<void>
  setError: (error: string | null) => void
  probeHealth: () => Promise<void>
  refreshPanel: () => Promise<void>
}

const VM_SETUP_POLL_INTERVAL_MS = 350

export function useShieldAutoActions({
  engine,
  snapshot,
  commitSnapshot,
  runMutation,
  setError,
  probeHealth,
  refreshPanel
}: UseShieldAutoActionsParams) {
  const [autoConfiguring, setAutoConfiguring] = useState(false)
  const [launchingVm, setLaunchingVm] = useState(false)
  const [vmSetupProgress, setVmSetupProgress] = useState<ShieldVmSetupProgress | null>(null)
  const [testingNodeId, setTestingNodeId] = useState<string | null>(null)
  const [actionNotice, setActionNotice] = useState<string | null>(null)
  const mountedRef = useRef(true)
  const vmReprobeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const vmSetupPollTimerRef = useRef<{ clear: () => void } | null>(null)
  const restorePollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const vmSetupPollGenRef = useRef(0)
  const launchingVmRef = useRef(false)
  const shownRunIdRef = useRef<string | null>(null)
  const refreshLatestPanel = useLatestHandler(refreshPanel)

  const stopVmSetupPolling = useCallback(() => {
    vmSetupPollGenRef.current += 1
    vmSetupPollTimerRef.current?.clear()
  }, [])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (vmReprobeTimerRef.current) {
        clearTimeout(vmReprobeTimerRef.current)
        vmReprobeTimerRef.current = null
      }
      if (restorePollTimerRef.current) {
        clearTimeout(restorePollTimerRef.current)
        restorePollTimerRef.current = null
      }
      stopVmSetupPolling()
    }
  }, [stopVmSetupPolling])

  const applyFrame = useCallback(
    (progress: ShieldVmSetupProgress) => {
      if (
        !mountedRef.current ||
        judgeShieldVmSetupFrame(progress, shownRunIdRef.current) === 'ignore-stale-run'
      ) {
        return
      }
      shownRunIdRef.current = progress.active ? progress.runId : null
      applyShieldVmSetupProgress(progress, {
        setProgress: setVmSetupProgress,
        setNotice: setActionNotice,
        commitSnapshot,
        clearActiveRun: () => {
          shownRunIdRef.current = null
        },
        stopPolling: stopVmSetupPolling,
        refreshPanel: () => {
          void refreshLatestPanel()
        }
      })
    },
    [commitSnapshot, refreshLatestPanel, stopVmSetupPolling]
  )

  const startVmSetupPolling = useCallback(
    (shieldApi: ShieldApiSource) => {
      if (restorePollTimerRef.current) {
        clearTimeout(restorePollTimerRef.current)
        restorePollTimerRef.current = null
      }
      vmSetupPollTimerRef.current?.clear()
      const gen = vmSetupPollGenRef.current
      vmSetupPollTimerRef.current = startVmSetupProgressPolling(
        shieldApi,
        (progress) => {
          if (mountedRef.current && gen === vmSetupPollGenRef.current) {
            applyFrame(progress)
          }
        },
        VM_SETUP_POLL_INTERVAL_MS
      )
    },
    [applyFrame]
  )

  const syncVmSetupProgress = useCallback(async () => {
    const shieldApi = readShieldApi()
    if (!shieldApi) {
      return
    }
    const gen = vmSetupPollGenRef.current
    const progress = await getShieldVmSetupProgressViaApi(shieldApi).catch(() => null)
    if (!mountedRef.current || !progress || gen !== vmSetupPollGenRef.current) {
      return
    }
    if (progress.active) {
      shownRunIdRef.current = progress.runId
      setVmSetupProgress(progress)
      vmSetupPollTimerRef.current?.clear()
      const genAtRestore = vmSetupPollGenRef.current
      // The restore read and the first poll can resolve in the same tick; give the restored frame a beat to paint.
      if (restorePollTimerRef.current) {
        clearTimeout(restorePollTimerRef.current)
      }
      restorePollTimerRef.current = setTimeout(() => {
        if (mountedRef.current && genAtRestore === vmSetupPollGenRef.current) {
          startVmSetupPolling(shieldApi)
        }
      }, VM_SETUP_POLL_INTERVAL_MS)
      return
    }
    applyFrame(progress)
  }, [applyFrame, startVmSetupPolling])

  const autoConfigureProxy = useCallback(
    () =>
      runMutation(async () => {
        setActionNotice(null)
        const shieldApi = readShieldApi()
        if (!shieldApi) {
          return
        }
        const result = await autoConfigureShieldProxyViaApi(
          shieldApi,
          engine,
          snapshot.account.id,
          snapshot
        )
        commitSnapshot(result.snapshot)
        if (!result.ok && result.message && mountedRef.current) {
          setActionNotice(result.message)
        }
      }, setAutoConfiguring),
    [commitSnapshot, engine, runMutation, snapshot]
  )

  const switchToStandardAndAutoConfigure = useCallback(
    () =>
      runMutation(async () => {
        setActionNotice(null)
        const shieldApi = readShieldApi()
        if (!shieldApi) {
          commitSnapshot((prev) => applyFallbackSettings(prev, { tier: 'standard' }))
          return
        }
        const { snapshot: next, notice } = await updateSettingsAndMaybeAutoDetectViaApi(
          shieldApi,
          engine,
          { tier: 'standard' },
          snapshot.nodes.length === 0
        )
        commitSnapshot(next)
        if (notice && mountedRef.current) {
          setActionNotice(notice)
        }
      }),
    [commitSnapshot, engine, runMutation, snapshot.nodes.length]
  )

  const launchVmApp = useCallback(async () => {
    if (launchingVmRef.current) {
      return
    }
    launchingVmRef.current = true
    await (async () => {
      await runMutation(async () => {
        setActionNotice(null)
        const shieldApi = readShieldApi()
        if (!shieldApi) {
          return
        }
        stopVmSetupPolling()
        const gen = vmSetupPollGenRef.current
        shownRunIdRef.current = `pending-${gen}`
        setVmSetupProgress(pendingVmSetupProgress(snapshot.vmRuntime, gen))
        await runShieldVmSetupFlow(
          {
            shieldApi,
            engine,
            snapshot,
            commitSnapshot,
            setVmSetupProgress,
            setActionNotice,
            vmReprobeTimerRef,
            probeHealth,
            refresh: refreshLatestPanel,
            gen,
            isCurrent: (token) => mountedRef.current && token === vmSetupPollGenRef.current,
            startVmSetupPolling,
            stopVmSetupPolling,
            applyFrame
          },
          gen
        )
      }, setLaunchingVm)
    })().finally(() => {
      launchingVmRef.current = false
    })
  }, [
    applyFrame,
    commitSnapshot,
    engine,
    probeHealth,
    refreshLatestPanel,
    runMutation,
    snapshot,
    startVmSetupPolling,
    stopVmSetupPolling
  ])

  const openVmInstallPage = useCallback(
    () =>
      runMutation(async () => {
        setActionNotice(null)
        const shieldApi = readShieldApi()
        if (shieldApi) {
          await openShieldVmInstallPageViaApi(shieldApi)
          return
        }
        openShieldVmDownloadPage()
      }),
    [runMutation]
  )

  const testNode = useCallback(
    async (nodeId: string): Promise<ShieldNodeTestResult | null> => {
      const shieldApi = readShieldApi()
      setTestingNodeId(nodeId)
      setError(null)
      return (async () => {
        try {
          const result: ShieldNodeTestResult = shieldApi
            ? adaptSharedNodeTestResult(await shieldApi.testShieldNode(nodeId))
            : { nodeId, ok: true, latencyMs: 42 }
          commitSnapshot((prev) => ({
            ...prev,
            nodes: prev.nodes.map((item) =>
              item.id === nodeId
                ? { ...item, lastLatencyMs: result.latencyMs, lastTestOk: result.ok }
                : item
            )
          }))
          return result
        } catch (cause: unknown) {
          if (mountedRef.current) {
            setError(toPlainShieldUiError(cause, '节点连通性测试没有完成，请稍后重试。'))
          }
          return null
        }
      })().finally(() => {
        if (mountedRef.current) {
          setTestingNodeId(null)
        }
      })
    },
    [commitSnapshot, setError]
  )

  return {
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
  }
}
