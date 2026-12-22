import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  applyFallbackDeleteNode,
  applyFallbackSettings,
  applyFallbackUpsertNode
} from './shield-panel-fallback-state'
import type {
  ManagedNetworkFallbackApi,
  ShieldChipTone,
  ShieldEngineId,
  ShieldNodeInput,
  ShieldNodeTestResult,
  ShieldSettings,
  ShieldSnapshot,
  TavroShieldApi
} from './shield-panel-types'
import {
  buildRedactedDiagnosticReport,
  createFallbackShieldSnapshot,
  deriveShieldChipState
} from './shield-panel-view-model'

type WindowWithShieldApi = Window & {
  api?: {
    shield?: TavroShieldApi
    settings?: { managedNetwork?: ManagedNetworkFallbackApi }
  }
}

const readShieldApi = (): TavroShieldApi | undefined =>
  typeof window === 'undefined' ? undefined : (window as WindowWithShieldApi).api?.shield

const readManagedNetworkApi = (): ManagedNetworkFallbackApi | undefined =>
  typeof window === 'undefined'
    ? undefined
    : (window as WindowWithShieldApi).api?.settings?.managedNetwork

export type UseTavroShieldPanelResult = {
  snapshot: ShieldSnapshot
  chipTone: ShieldChipTone
  isStale: boolean
  loading: boolean
  probing: boolean
  saving: boolean
  testingNodeId: string | null
  error: string | null
  isFallbackMode: boolean
  reload: () => Promise<void>
  probeHealth: () => Promise<void>
  updateSettings: (patch: Partial<ShieldSettings>) => Promise<void>
  upsertNode: (node: ShieldNodeInput) => Promise<void>
  deleteNode: (nodeId: string) => Promise<void>
  testNode: (nodeId: string) => Promise<ShieldNodeTestResult | null>
  bindAccount: (proxyNodeId: string | null) => Promise<void>
  trustNewExit: () => Promise<void>
  exportReport: () => Promise<string>
}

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
  const [testingNodeId, setTestingNodeId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [isFallbackMode, setIsFallbackMode] = useState(() => !readShieldApi())
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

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
          setError(cause instanceof Error ? cause.message : String(cause))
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
          commitSnapshot(await shieldApi.getShieldSnapshot({ engine }))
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

  useEffect(() => {
    void loadSnapshot()
  }, [loadSnapshot])

  useEffect(() => {
    if (open) {
      void loadSnapshot()
    }
  }, [open, loadSnapshot])

  const probeHealth = useCallback(
    () =>
      runMutation(async () => {
        const shieldApi = readShieldApi()
        if (shieldApi) {
          commitSnapshot(await shieldApi.probeShieldHealth({ engine, forceRefresh: true }))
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

  const updateSettings = useCallback(
    (patch: Partial<ShieldSettings>) =>
      runMutation(async () => {
        const shieldApi = readShieldApi()
        if (shieldApi) {
          commitSnapshot(await shieldApi.updateShieldSettings({ ...patch, engine }))
        } else {
          commitSnapshot((prev) => applyFallbackSettings(prev, patch))
        }
      }),
    [commitSnapshot, engine, runMutation]
  )

  const upsertNode = useCallback(
    (node: ShieldNodeInput) =>
      runMutation(async () => {
        const shieldApi = readShieldApi()
        if (shieldApi) {
          commitSnapshot(await shieldApi.upsertShieldNode(node))
        } else {
          commitSnapshot((prev) => applyFallbackUpsertNode(prev, node))
        }
      }),
    [commitSnapshot, runMutation]
  )

  const deleteNode = useCallback(
    (nodeId: string) =>
      runMutation(async () => {
        const shieldApi = readShieldApi()
        if (shieldApi) {
          commitSnapshot(await shieldApi.deleteShieldNode(nodeId))
        } else {
          commitSnapshot((prev) => applyFallbackDeleteNode(prev, nodeId))
        }
      }),
    [commitSnapshot, runMutation]
  )

  const testNode = useCallback(
    async (nodeId: string): Promise<ShieldNodeTestResult | null> => {
      const shieldApi = readShieldApi()
      setTestingNodeId(nodeId)
      setError(null)
      try {
        const result: ShieldNodeTestResult = shieldApi
          ? await shieldApi.testShieldNode(nodeId)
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
    [commitSnapshot]
  )

  const bindAccount = useCallback(
    (proxyNodeId: string | null) =>
      runMutation(async () => {
        const shieldApi = readShieldApi()
        if (shieldApi) {
          commitSnapshot(
            await shieldApi.bindShieldAccount({
              engine,
              accountId: snapshot.account.id,
              proxyNodeId
            })
          )
        } else {
          commitSnapshot((prev) => ({
            ...prev,
            account: { ...prev.account, boundNodeId: proxyNodeId }
          }))
        }
      }),
    [commitSnapshot, engine, runMutation, snapshot.account.id]
  )

  const trustNewExit = useCallback(
    () =>
      runMutation(async () => {
        const shieldApi = readShieldApi()
        if (shieldApi) {
          await shieldApi.clearShieldTrustedExit({ engine, accountId: snapshot.account.id })
          commitSnapshot(await shieldApi.probeShieldHealth({ engine, forceRefresh: true }))
        } else {
          commitSnapshot((prev) => ({
            ...prev,
            trustedExit: prev.exit,
            driftDetected: false,
            account: { ...prev.account, trustedExit: prev.exit }
          }))
        }
      }),
    [commitSnapshot, engine, runMutation, snapshot.account.id]
  )

  const exportReport = useCallback(async (): Promise<string> => {
    const shieldApi = readShieldApi()
    if (shieldApi) {
      try {
        const report = await shieldApi.exportRedactedShieldReport({ engine })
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
    testingNodeId,
    error,
    isFallbackMode,
    reload: loadSnapshot,
    probeHealth,
    updateSettings,
    upsertNode,
    deleteNode,
    testNode,
    bindAccount,
    trustNewExit,
    exportReport
  }
}
