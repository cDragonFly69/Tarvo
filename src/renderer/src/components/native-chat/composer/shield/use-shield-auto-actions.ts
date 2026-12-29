import { useCallback, useEffect, useRef, useState } from 'react'
import { autoConfigureShieldProxyViaApi, readShieldApi } from './shield-panel-api-dispatch'
import { adaptSharedNodeTestResult } from './shield-panel-backend-adapter'
import type { ShieldEngineId, ShieldNodeTestResult, ShieldSnapshot } from './shield-panel-types'
import { toPlainShieldUiError } from './shield-panel-view-model'

type UseShieldAutoActionsParams = {
  engine: ShieldEngineId
  snapshot: ShieldSnapshot
  commitSnapshot: (updater: ShieldSnapshot | ((prev: ShieldSnapshot) => ShieldSnapshot)) => void
  runMutation: (task: () => Promise<void>, setBusy?: (busy: boolean) => void) => Promise<void>
  setError: (error: string | null) => void
}

export function useShieldAutoActions({
  engine,
  snapshot,
  commitSnapshot,
  runMutation,
  setError
}: UseShieldAutoActionsParams) {
  const [autoConfiguring, setAutoConfiguring] = useState(false)
  const [testingNodeId, setTestingNodeId] = useState<string | null>(null)
  const [actionNotice, setActionNotice] = useState<string | null>(null)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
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

  const testNode = useCallback(
    async (nodeId: string): Promise<ShieldNodeTestResult | null> => {
      setTestingNodeId(nodeId)
      setError(null)
      return (async () => {
        try {
          const shieldApi = readShieldApi()
          if (!shieldApi) {
            return null
          }
          const raw = await shieldApi.testShieldNode(nodeId)
          const result = adaptSharedNodeTestResult(raw)
          commitSnapshot((prev) => ({
            ...prev,
            nodes: prev.nodes.map((node) =>
              node.id === nodeId
                ? { ...node, lastLatencyMs: result.latencyMs, lastTestOk: result.ok }
                : node
            )
          }))
          return result
        } catch (cause: unknown) {
          if (mountedRef.current) {
            setError(toPlainShieldUiError(cause, '节点检测失败，请稍后重试。'))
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
    testingNodeId,
    actionNotice,
    setActionNotice,
    autoConfigureProxy,
    testNode
  }
}
