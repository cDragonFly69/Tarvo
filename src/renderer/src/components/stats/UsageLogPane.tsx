import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Button } from '../ui/button'
import { LoadingSpinner } from '../ui/LoadingSpinner'
import { useAppStore } from '../../store'
import { usageApiForHost, usageHostKey } from '../../store/slices/usage/usage-host'
import { callAntigravityAccounts } from '@/runtime/provider-accounts/sign-in/runtime-antigravity-accounts-client'
import type {
  UsageLogEntry,
  UsageLogProvider
} from '../../../../shared/agent-usage/analytics/usage-log-types'
import { formatTokens, formatUsd } from './t3-code/usage-format'
import { UsageLogPoller } from './usage-log-poller'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'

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
const LABELS = {
  claude: 'Claude',
  codex: 'Codex',
  opencode: 'OpenCode',
  muse: 'Muse',
  antigravity: 'Antigravity'
}
const POLL_MS = 5000

export function UsageLogPane({
  providers = PROVIDERS,
  scope = 'all'
}: {
  providers?: readonly UsageLogProvider[]
  scope?: 'all' | 'tavro'
}): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const host = useAppStore((state) => state.statsHost)
  const epoch = useAppStore((state) => state.statsHostEpoch)
  const selection = [...new Set(providers)].sort().join(',')
  const sourceOwner = `${usageHostKey(host)}:${epoch}:${selection}`
  const [rows, setRows] = useState<UsageLogEntry[]>([])
  const [sourceRefresh, setSourceRefresh] = useState(0)
  const [sources, setSources] = useState<{
    owner: string
    labels: Partial<Record<UsageLogProvider, string>>
    failures: string[]
  } | null>(null)
  const providerSources = sources?.owner === sourceOwner ? sources.labels : {}
  const sourceFailures = sources?.owner === sourceOwner ? sources.failures : []
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [updatedAt, setUpdatedAt] = useState<number | null>(null)
  const refresh = useRef<() => void>(() => {})

  useEffect(() => {
    let active = true
    const loadSources = async (): Promise<void> => {
      const next: Partial<Record<UsageLogProvider, string>> = {}
      const ccSwitch = window.api?.ccSwitch
      const selected = PROVIDERS.filter((provider) => selection.split(',').includes(provider))
      const results = await Promise.allSettled(
        selected.map(async (provider) => {
          if (provider === 'antigravity') {
            const state = await callAntigravityAccounts(host, { runtime: 'host' }, 'List')
            return state.currentAccount?.email ?? null
          }
          if (
            host.kind === 'local' &&
            ccSwitch &&
            (provider === 'claude' || provider === 'codex')
          ) {
            const [providersList, accountsList] = await Promise.all([
              ccSwitch.list(provider),
              ccSwitch.accounts(provider)
            ])
            const activeAccount = accountsList.find((item) => item.current)
            const activeProvider = providersList.find((item) => item.current)
            return activeAccount?.name ?? activeProvider?.name ?? null
          }
          return null
        })
      )
      const failures: string[] = []
      results.forEach((result, index) => {
        const provider = selected[index]!
        if (result.status === 'fulfilled') {
          if (result.value) {
            next[provider] = result.value
          }
        } else {
          failures.push(LABELS[provider])
        }
      })
      if (active) {
        setSources({ owner: sourceOwner, labels: next, failures })
      }
    }
    void loadSources()
    return () => {
      active = false
    }
  }, [host, sourceOwner, selection, sourceRefresh])
  useLayoutEffect(() => {
    let active = true
    let running = false
    const poller = new UsageLogPoller(POLL_MS)
    setRows([])
    setError(null)
    setUpdatedAt(null)
    const selected = PROVIDERS.filter((provider) => selection.split(',').includes(provider))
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
          rows: await usageApiForHost(host, API_KEYS[provider]).getUsageLog({ scope, limit: 200 })
        }))
      )
      if (!active) {
        return
      }
      const successful = results.flatMap((result) =>
        result.status === 'fulfilled' ? [result.value] : []
      )
      setRows((previous) =>
        [
          ...previous.filter(
            (row) => !successful.some((result) => result.provider === row.provider)
          ),
          ...successful.flatMap((result) => result.rows)
        ]
          .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))
          .slice(0, 200)
      )
      const failures = results.flatMap((result, index) =>
        result.status === 'rejected' ? [LABELS[selected[index]]] : []
      )
      setError(failures.length ? failures.join(', ') : null)
      setUpdatedAt(Date.now())
      setBusy(false)
      running = false
      poller.schedule(() => void read())
    }
    refresh.current = () => {
      poller.clear()
      void read()
    }
    const onVisible = (): void => {
      if (document.visibilityState === 'visible') {
        refresh.current()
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
  const tokens = (value: number | null): string =>
    value === null ? t('t3Usage.source.logUnknown', 'Not reported') : formatTokens(value)
  const resolveSourceAccount = (row: UsageLogEntry): string => {
    const parts: string[] = row.source ? [row.source] : []
    if (row.account) {
      parts.push(row.account)
    } else {
      const configured = providerSources[row.provider]
      parts.push(
        configured
          ? t('t3Usage.source.logCurrentAccount', 'Current: {{account}}', { account: configured })
          : t('t3Usage.source.logAccountUnrecorded', 'Account not recorded')
      )
    }
    return [...new Set(parts)].join(' · ')
  }
  return (
    <section className="space-y-4" aria-label={t('t3Usage.source.usageLog', 'Usage log')}>
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1">
          <h3 className="text-sm font-semibold">{t('t3Usage.source.usageLog', 'Usage log')}</h3>
          <p className="text-xs text-muted-foreground">
            {t(
              't3Usage.source.logDescription',
              'Latest 200 records within 48 hours. Updates when the runtime reports usage; totals are not a subscription bill.'
            )}
          </p>
          {updatedAt ? (
            <p className="text-xs text-muted-foreground">
              {new Date(updatedAt).toLocaleTimeString(locale)}
            </p>
          ) : null}
        </div>
        <Button
          variant="outline"
          size="sm"
          className="shrink-0"
          disabled={busy}
          onClick={() => {
            setSourceRefresh((revision) => revision + 1)
            refresh.current()
          }}
        >
          {busy ? <LoadingSpinner className="size-4" /> : null}
          {t('t3Usage.source.refresh', 'Refresh usage')}
        </Button>
      </div>
      {sourceFailures.length ? (
        <p role="status" className="text-xs text-muted-foreground">
          {t(
            't3Usage.source.logAccountsFailed',
            'Current accounts could not be read: {{providers}}.',
            { providers: sourceFailures.join(', ') }
          )}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {t(
            't3Usage.source.logFailed',
            'Usage log could not be refreshed: {{providers}}. Last confirmed records are retained.',
            { providers: error }
          )}
        </p>
      ) : null}
      {!rows.length ? (
        <p role="status" className="text-sm text-muted-foreground">
          {busy
            ? t('t3Usage.source.logLoading', 'Reading usage records…')
            : t(
                't3Usage.source.logEmpty',
                'No usage records in this scope. Enable tracking for the provider; records appear when it reports usage.'
              )}
        </p>
      ) : (
        <div className="min-w-0 overflow-x-auto scrollbar-sleek" data-usage-log-scroll="">
          <table className="w-full whitespace-nowrap text-left text-xs">
            <thead className="border-b text-muted-foreground">
              <tr>
                {[
                  t('t3Usage.source.logTime', 'Time'),
                  t('t3Usage.source.logProvider', 'Provider'),
                  t('t3Usage.source.logSourceAccount', 'Source / Account'),
                  t('t3Usage.source.logSession', 'Session'),
                  t('t3Usage.source.logModel', 'Model'),
                  t('t3Usage.source.logInput', 'Uncached input'),
                  t('t3Usage.source.logOutput', 'Output'),
                  t('t3Usage.source.logCache', 'Cache read'),
                  t('t3Usage.source.logWrite', 'Cache write'),
                  t('t3Usage.source.logTotal', 'Total tokens'),
                  t('t3Usage.source.logCost', 'Reported cost')
                ].map((label) => (
                  <th key={label} className="px-2 py-3 font-medium">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-b border-border/60">
                  <td className="whitespace-nowrap px-2 py-3">
                    <time dateTime={row.timestamp}>
                      {new Date(row.timestamp).toLocaleString(locale)}
                    </time>
                  </td>
                  <td className="px-2 py-3">{LABELS[row.provider]}</td>
                  <td className="px-2 py-3 text-muted-foreground" title={resolveSourceAccount(row)}>
                    {resolveSourceAccount(row)}
                  </td>
                  <td className="max-w-36 truncate px-2 py-3" title={row.sessionId}>
                    {row.sessionId}
                  </td>
                  <td className="px-2 py-3">
                    {row.model ?? t('t3Usage.source.logUnknown', 'Not reported')}
                  </td>
                  {Object.entries({
                    input: row.inputTokens,
                    output: row.outputTokens,
                    cacheRead: row.cachedInputTokens,
                    cacheWrite: row.cacheWriteTokens,
                    total: row.totalTokens
                  }).map(([column, value]) => (
                    <td key={column} className="whitespace-nowrap px-2 py-3 tabular-nums">
                      {tokens(value)}
                    </td>
                  ))}
                  <td className="whitespace-nowrap px-2 py-3 tabular-nums">
                    {row.costUsd === null
                      ? t('t3Usage.source.logUnknown', 'Not reported')
                      : formatUsd(row.costUsd)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
