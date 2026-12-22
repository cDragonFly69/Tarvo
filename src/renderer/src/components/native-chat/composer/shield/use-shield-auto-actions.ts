import { useCallback, useEffect, useRef, useState } from 'react'
import type { ShieldVmSetupProgress } from '../../../../../../shared/security/shield-types'
import {
  autoConfigureShieldProxyViaApi,
  getShieldVmSetupProgressViaApi,
  launchShieldVmAppViaApi,
  openShieldVmInstallPageViaApi,
  readShieldApi,
  setupShieldVmIsolationViaApi,
  updateSettingsAndMaybeAutoDetectViaApi
} from './shield-panel-api-dispatch'
import { adaptSharedNodeTestResult, adaptShieldSnapshot } from './shield-panel-backend-adapter'
import { applyFallbackSettings } from './shield-panel-fallback-state'
import type { ShieldEngineId, ShieldNodeTestResult, ShieldSnapshot } from './shield-panel-types'

type UseShieldAutoActionsParams = {
  engine: ShieldEngineId
  snapshot: ShieldSnapshot
  commitSnapshot: (updater: ShieldSnapshot | ((prev: ShieldSnapshot) => ShieldSnapshot)) => void
  runMutation: (task: () => Promise<void>, setBusy?: (busy: boolean) => void) => Promise<void>
  setError: (error: string | null) => void
  probeHealth: () => Promise<void>
}

export function useShieldAutoActions({
  engine,
  snapshot,
  commitSnapshot,
  runMutation,
  setError,
  probeHealth
}: UseShieldAutoActionsParams) {
  const [autoConfiguring, setAutoConfiguring] = useState(false)
  const [launchingVm, setLaunchingVm] = useState(false)
  const [vmSetupProgress, setVmSetupProgress] = useState<ShieldVmSetupProgress | null>(null)
  const [testingNodeId, setTestingNodeId] = useState<string | null>(null)
  const [actionNotice, setActionNotice] = useState<string | null>(null)
  const mountedRef = useRef(true)
  const vmReprobeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const vmSetupPollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null)

  const stopVmSetupPolling = useCallback(() => {
    if (vmSetupPollTimerRef.current) {
      clearInterval(vmSetupPollTimerRef.current)
      vmSetupPollTimerRef.current = null
    }
  }, [])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (vmReprobeTimerRef.current) {
        clearTimeout(vmReprobeTimerRef.current)
        vmReprobeTimerRef.current = null
      }
      stopVmSetupPolling()
    }
  }, [stopVmSetupPolling])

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

  const syncVmSetupProgress = useCallback(async () => {
    const shieldApi = readShieldApi()
    if (!shieldApi) {
      return
    }
    const progress = await getShieldVmSetupProgressViaApi(shieldApi).catch(() => null)
    if (!mountedRef.current || !progress) {
      return
    }
    if (progress.active) {
      setVmSetupProgress(progress)
    }
  }, [])

  const launchVmApp = useCallback(
    () =>
      runMutation(async () => {
        setActionNotice(null)
        const shieldApi = readShieldApi()
        if (!shieldApi) {
          return
        }

        const appName = snapshot.vmRuntime?.installedAppName
        const alreadyRunning = snapshot.vmRuntime?.state === 'running'
        const optimisticApp = appName ?? 'OrbStack'
        setVmSetupProgress({
          runId: 'pending',
          active: true,
          step: alreadyRunning ? 'configuring-isolation' : 'starting-vm',
          stepIndex: alreadyRunning ? 3 : 1,
          totalSteps: 3,
          ...(appName ? { appName } : {}),
          message: alreadyRunning ? '正在完成完全隔离配置与体检…' : `正在启动 ${optimisticApp}…`,
          updatedAt: Date.now()
        })

        if (
          'setupShieldVmIsolation' in shieldApi &&
          typeof shieldApi.setupShieldVmIsolation === 'function'
        ) {
          stopVmSetupPolling()
          vmSetupPollTimerRef.current = setInterval(() => {
            void getShieldVmSetupProgressViaApi(shieldApi)
              .then((progress) => {
                if (!mountedRef.current || !progress) {
                  return
                }
                setVmSetupProgress(progress)
                if (progress.vmRuntime) {
                  commitSnapshot((prev) => ({
                    ...prev,
                    vmRuntime: progress.vmRuntime ?? prev.vmRuntime
                  }))
                }
              })
              .catch(() => {})
          }, 350)

          try {
            const finalProgress = await setupShieldVmIsolationViaApi(
              shieldApi,
              engine,
              snapshot.account.id
            )
            if (!mountedRef.current || !finalProgress) {
              return
            }
            if (finalProgress.snapshot) {
              commitSnapshot(adaptShieldSnapshot(engine, finalProgress.snapshot))
            } else if (finalProgress.vmRuntime) {
              commitSnapshot((prev) => ({
                ...prev,
                vmRuntime: finalProgress.vmRuntime ?? prev.vmRuntime
              }))
            }
            if (finalProgress.step === 'completed') {
              setVmSetupProgress(null)
              setActionNotice(finalProgress.message)
            } else {
              setVmSetupProgress(finalProgress)
            }
            return
          } catch (cause: unknown) {
            if (mountedRef.current) {
              const msg = cause instanceof Error ? cause.message : String(cause)
              setVmSetupProgress({
                runId: 'failed',
                active: false,
                step: 'failed',
                stepIndex: 1,
                totalSteps: 3,
                ...(appName ? { appName } : {}),
                message: msg,
                error: msg,
                updatedAt: Date.now()
              })
            }
            return
          } finally {
            stopVmSetupPolling()
          }
        }

        const result = await launchShieldVmAppViaApi(shieldApi, snapshot)
        commitSnapshot((prev) => ({
          ...prev,
          vmRuntime: result.vmRuntime ?? prev.vmRuntime
        }))
        if (!result.ok) {
          if (mountedRef.current) {
            const msg = result.message || '启动虚拟环境失败，请重试。'
            setVmSetupProgress({
              runId: 'failed',
              active: false,
              step: 'failed',
              stepIndex: 1,
              totalSteps: 3,
              ...(appName ? { appName } : {}),
              message: msg,
              error: msg,
              updatedAt: Date.now()
            })
          }
          return
        }
        if (mountedRef.current) {
          setVmSetupProgress(null)
          if (result.message) {
            setActionNotice(result.message)
          }
        }
        if (vmReprobeTimerRef.current) {
          clearTimeout(vmReprobeTimerRef.current)
        }
        vmReprobeTimerRef.current = setTimeout(() => {
          vmReprobeTimerRef.current = null
          if (mountedRef.current) {
            void probeHealth()
          }
        }, 3500)
      }, setLaunchingVm),
    [commitSnapshot, engine, probeHealth, runMutation, snapshot, stopVmSetupPolling]
  )

  const openVmInstallPage = useCallback(
    () =>
      runMutation(async () => {
        setActionNotice(null)
        const shieldApi = readShieldApi()
        if (shieldApi) {
          await openShieldVmInstallPageViaApi(shieldApi)
          return
        }
        if (typeof window !== 'undefined') {
          window.open('https://orbstack.dev/download', '_blank', 'noopener,noreferrer')
        }
      }),
    [runMutation]
  )

  const testNode = useCallback(
    async (nodeId: string): Promise<ShieldNodeTestResult | null> => {
      const shieldApi = readShieldApi()
      setTestingNodeId(nodeId)
      setError(null)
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
          setError(cause instanceof Error ? cause.message : String(cause))
        }
        return null
      } finally {
        if (mountedRef.current) {
          setTestingNodeId(null)
        }
      }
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
