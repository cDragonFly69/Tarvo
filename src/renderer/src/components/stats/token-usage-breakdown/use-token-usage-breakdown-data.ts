import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type {
  UsageLogEntry,
  UsageLogProvider
} from '../../../../../shared/agent-usage/analytics/usage-log-types'
import type { UsageBillingContext } from '../../../../../shared/agent-usage/analytics/usage-billing-classification'
import { useAppStore } from '../../../store'
import { usageApiForHost } from '../../../store/slices/usage/usage-host'
import { UsageLogPoller } from '../usage-log-poller'
import { loadUsageBillingContext } from './usage-billing-context-loader'

const PROVIDERS: readonly UsageLogProvider[] = [
  'claude',
  'codex',
  'opencode',
  'muse',
  'antigravity'
]
const API_KEYS = {
  claude: 'claudeUsage',
  codex: 'codexUsage',
  opencode: 'openCodeUsage',
  muse: 'museUsage',
  antigravity: 'antigravityUsage'
} as const
const LABELS: Record<UsageLogProvider, string> = {
  claude: 'Claude',
  codex: 'Codex',
  opencode: 'OpenCode',
  muse: 'Muse',
  antigravity: 'Antigravity'
}
const POLL_MS = 5000
const LOG_LIMIT = 1000
const EMPTY_CONTEXT: UsageBillingContext = {}

export type TokenUsageBreakdownData = {
  rows: UsageLogEntry[]
  context: UsageBillingContext
  loading: boolean
  busy: boolean
  error: string | null
  updatedAt: number | null
  refresh: () => void
}

export function useTokenUsageBreakdownData(
  providers: readonly UsageLogProvider[],
  scope: 'all' | 'tavro'
): TokenUsageBreakdownData {
  const host = useAppStore((state) => state.statsHost)
  const epoch = useAppStore((state) => state.statsHostEpoch)
  const selection = [...new Set(providers)].sort().join(',')
  const [rows, setRows] = useState<UsageLogEntry[]>([])
  const [context, setContext] = useState<UsageBillingContext>(EMPTY_CONTEXT)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [updatedAt, setUpdatedAt] = useState<number | null>(null)
  const refreshLog = useRef<() => void>(() => {})
  const refreshContext = useRef<() => void>(() => {})

  useEffect(() => {
    let active = true
    const load = async (): Promise<void> => {
      const next = await loadUsageBillingContext(host).catch(() => EMPTY_CONTEXT)
      if (active) {
        setContext(next)
      }
    }
    refreshContext.current = () => {
      void load()
    }
    void load()
    return () => {
      active = false
      refreshContext.current = () => {}
    }
  }, [host, epoch])

  useLayoutEffect(() => {
    let active = true
    let running = false
    const poller = new UsageLogPoller(POLL_MS)
    const selected = PROVIDERS.filter((provider) => selection.split(',').includes(provider))
    setRows([])
    setError(null)
    setUpdatedAt(null)
    if (!selected.length) {
      setBusy(false)
      return () => {
        active = false
        poller.stop()
      }
    }
    const read = async (): Promise<void> => {
      if (!active || running) {
        return
      }
      if (document.visibilityState === 'hidden') {
        poller.schedule(() => void read())
        return
      }
      running = true
      setBusy(true)
      const results = await Promise.allSettled(
        selected.map(async (provider) => ({
          provider,
          rows: await usageApiForHost(host, API_KEYS[provider]).getUsageLog({
            scope,
            limit: LOG_LIMIT
          })
        }))
      )
      if (!active) {
        return
      }
      const successful = results.flatMap((result) =>
        result.status === 'fulfilled' ? [result.value] : []
      )
      setRows((previous) => {
        const succeeded = new Set(successful.map((result) => result.provider))
        return [
          ...previous.filter((row) => !succeeded.has(row.provider)),
          ...successful.flatMap((result) => result.rows)
        ].sort((left, right) => Date.parse(right.timestamp) - Date.parse(left.timestamp))
      })
      const failures = results.flatMap((result, index) =>
        result.status === 'rejected' ? [LABELS[selected[index]!]] : []
      )
      setError(failures.length ? failures.join(', ') : null)
      setUpdatedAt(Date.now())
      setBusy(false)
      running = false
      poller.schedule(() => void read())
    }
    refreshLog.current = () => {
      poller.clear()
      void read()
    }
    const onVisible = (): void => {
      if (document.visibilityState === 'visible') {
        refreshLog.current()
      }
    }
    document.addEventListener('visibilitychange', onVisible)
    void read()
    return () => {
      active = false
      poller.stop()
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [host, epoch, scope, selection])

  const refresh = useCallback(() => {
    refreshLog.current()
    refreshContext.current()
  }, [])

  return {
    rows,
    context,
    loading: busy && rows.length === 0,
    busy,
    error,
    updatedAt,
    refresh
  }
}
