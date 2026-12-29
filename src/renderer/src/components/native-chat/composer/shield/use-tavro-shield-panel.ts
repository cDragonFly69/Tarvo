import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  fetchShieldSnapshotViaApi,
  probeShieldHealthViaApi,
  readManagedNetworkApi,
  readShieldApi
} from './shield-panel-api-dispatch'
import { useShieldExternalSnapshotSync } from './shield-snapshot-sync'
import { useShieldAutoActions } from './use-shield-auto-actions'
import { useShieldPanelMutations } from './use-shield-panel-mutations'
import type {
  ShieldEngineId,
  ShieldSnapshot,
  UseTavroShieldPanelResult
} from './shield-panel-types'
import {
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
  useLayoutEffect(() => {
    snapshotRef.current = snapshot
  })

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
      await (async () => {
        try {
          await task()
        } catch (cause: unknown) {
          if (mountedRef.current) {
            setError(toPlainShieldUiError(cause, '操作未能完成，请稍后重试。'))
          }
        }
      })().finally(() => {
        if (mountedRef.current) {
          setBusy(false)
        }
      })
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
    testingNodeId,
    actionNotice,
    setActionNotice,
    autoConfigureProxy,
    testNode
  } = useShieldAutoActions({
    engine,
    snapshot,
    commitSnapshot,
    runMutation,
    setError
  })

  const { updateSettings, upsertNode, deleteNode, bindAccount, trustNewExit, exportReport } =
    useShieldPanelMutations({
      engine,
      snapshot,
      snapshotRef,
      commitSnapshot,
      runMutation,
      setActionNotice
    })

  const { tone: chipTone, isStale } = useMemo(() => deriveShieldChipState(snapshot), [snapshot])

  return {
    snapshot,
    chipTone,
    isStale,
    loading,
    probing,
    saving,
    autoConfiguring,
    testingNodeId,
    error,
    actionNotice,
    isFallbackMode,
    reload: loadSnapshot,
    probeHealth,
    updateSettings,
    autoConfigureProxy,
    upsertNode,
    deleteNode,
    testNode,
    bindAccount,
    trustNewExit,
    exportReport
  }
}
