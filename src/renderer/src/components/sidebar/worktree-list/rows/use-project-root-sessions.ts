import { useCallback, useMemo, useRef, useSyncExternalStore } from 'react'
import { useStore } from 'zustand'
import { useAppStateView } from '@/store/retained-views/app-state-view'
import type { DashboardAgentRow } from '@/components/dashboard/rows/dashboard-agent-row'
import type { Worktree } from '../../../../../../shared/worktree/types'

/** Each workspace's top-level sessions, re-read on any change to one of their rows. */
export function useProjectWorktreeRootSessions(
  worktrees: readonly Worktree[]
): ReadonlyMap<string, readonly DashboardAgentRow[]> {
  const store = useAppStateView()
  const projection = useStore(store, (state) => state.agentStatusByPaneKey.projection)
  const worktreeIds = useMemo(() => worktrees.map((w) => w.id), [worktrees])

  const subscribe = useCallback(
    (listener: () => void) => {
      if (worktreeIds.length === 0) {
        return () => {}
      }
      const unsubscribers = worktreeIds.map((id) => projection.subscribe(`list\0${id}`, listener))
      return () => {
        for (const unsubscribe of unsubscribers) {
          unsubscribe()
        }
      }
    },
    [projection, worktreeIds]
  )

  // Cache snapshot by root-key signature so useSyncExternalStore gets a referentially stable value.
  const cacheRef = useRef<{
    signature: string
    map: ReadonlyMap<string, readonly DashboardAgentRow[]>
  }>({ signature: '', map: new Map() })

  const getSnapshot = useCallback((): ReadonlyMap<string, readonly DashboardAgentRow[]> => {
    const parts: string[] = []
    const next = new Map<string, readonly DashboardAgentRow[]>()
    for (const id of worktreeIds) {
      const keys = projection.display.roots(id)
      const rows: DashboardAgentRow[] = []
      for (const key of keys) {
        const row = projection.row(key)
        if (row) {
          rows.push(row)
          parts.push(
            `${id}:${key}:${row.state}:${row.startedAt}:${row.entry.stateStartedAt}:${row.entry.prompt ?? ''}`
          )
        }
      }
      if (rows.length > 0) {
        next.set(id, rows)
      }
    }
    const signature = parts.join('|')
    if (signature === cacheRef.current.signature) {
      return cacheRef.current.map
    }
    cacheRef.current = { signature, map: next }
    return next
  }, [projection, worktreeIds])

  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}
