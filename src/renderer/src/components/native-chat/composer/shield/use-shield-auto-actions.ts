import { useCallback, useEffect, useRef, useState } from 'react'
import {
  autoConfigureShieldProxyViaApi,
  launchShieldVmAppViaApi,
  openShieldVmInstallPageViaApi,
  readShieldApi,
  updateSettingsAndMaybeAutoDetectViaApi
} from './shield-panel-api-dispatch'
import { adaptSharedNodeTestResult } from './shield-panel-backend-adapter'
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
  const [testingNodeId, setTestingNodeId] = useState<string | null>(null)
  const [actionNotice, setActionNotice] = useState<string | null>(null)
  const mountedRef = useRef(true)
  const vmReprobeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (vmReprobeTimerRef.current) {
        clearTimeout(vmReprobeTimerRef.current)
        vmReprobeTimerRef.current = null
      }
    }
  }, [])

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

  const launchVmApp = useCallback(
    () =>
      runMutation(async () => {
        setActionNotice(null)
        const shieldApi = readShieldApi()
        if (!shieldApi) {
          return
        }
        const result = await launchShieldVmAppViaApi(shieldApi, snapshot)
        commitSnapshot((prev) => ({
          ...prev,
          vmRuntime: result.vmRuntime ?? prev.vmRuntime
        }))
        if (result.message && mountedRef.current) {
          setActionNotice(result.message)
        }
        if (result.ok) {
          if (vmReprobeTimerRef.current) {
            clearTimeout(vmReprobeTimerRef.current)
          }
          vmReprobeTimerRef.current = setTimeout(() => {
            vmReprobeTimerRef.current = null
            if (mountedRef.current) {
              void probeHealth()
            }
          }, 3500)
        }
      }, setLaunchingVm),
    [commitSnapshot, probeHealth, runMutation, snapshot]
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
    testingNodeId,
    actionNotice,
    setActionNotice,
    autoConfigureProxy,
    launchVmApp,
    openVmInstallPage,
    switchToStandardAndAutoConfigure,
    testNode
  }
}
