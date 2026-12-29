import { useCallback, useEffect, useRef, useState } from 'react'
import type { SkillStatsSnapshot } from '../../../../../shared/skill-stats/skill-stats-types'

const EMPTY_SNAPSHOT: SkillStatsSnapshot = {
  inventory: [],
  events: [],
  scannedAt: 0,
  cached: false
}

export type SkillUsageStatsData = {
  snapshot: SkillStatsSnapshot
  loading: boolean
  refreshing: boolean
  error: string | null
  refresh: () => void
}

export function useSkillUsageStats(): SkillUsageStatsData {
  const [snapshot, setSnapshot] = useState<SkillStatsSnapshot>(EMPTY_SNAPSHOT)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const mountedRef = useRef(true)

  const load = useCallback(async (forceRefresh: boolean) => {
    const getStats = window.api?.skills?.getUsageStats
    if (typeof getStats !== 'function') {
      if (mountedRef.current) {
        setSnapshot(EMPTY_SNAPSHOT)
        setLoading(false)
        setRefreshing(false)
      }
      return
    }

    if (forceRefresh) {
      setRefreshing(true)
    } else {
      setLoading(true)
    }
    setError(null)

    await (async () => {
      try {
        const next = await getStats({ forceRefresh })
        if (!mountedRef.current) {
          return
        }
        setSnapshot(next)
      } catch (err) {
        if (!mountedRef.current) {
          return
        }
        setError(err instanceof Error ? err.message : 'Failed to load skill usage statistics')
      }
    })().finally(() => {
      if (mountedRef.current) {
        setLoading(false)
        setRefreshing(false)
      }
    })
  }, [])

  useEffect(() => {
    mountedRef.current = true
    void load(false)
    return () => {
      mountedRef.current = false
    }
  }, [load])

  const refresh = useCallback(() => {
    void load(true)
  }, [load])

  return {
    snapshot,
    loading,
    refreshing,
    error,
    refresh
  }
}
