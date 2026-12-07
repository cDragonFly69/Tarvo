import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Button } from '../ui/button'
import { LoadingSpinner } from '../ui/LoadingSpinner'
import { useAppStore } from '../../store'
import { usageApiForHost } from '../../store/slices/usage/usage-host'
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
  const rateLimits = useAppStore((state) => state.rateLimits)
  const selection = [...new Set(providers)].sort().join(',')
  const [rows, setRows] = useState<UsageLogEntry[]>([])
  const [providerSources, setProviderSources] = useState<Partial<Record<UsageLogProvider, string>>>(
    {}
  )
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [updatedAt, setUpdatedAt] = useState<number | null>(null)
  const refresh = useRef<() => void>(() => {})

  useEffect(() => {
    let active = true
    const loadSources = async (): Promise<void> => {
      const next: Partial<Record<UsageLogProvider, string>> = {}
      const ccSwitch = window.api?.ccSwitch
      if (ccSwitch) {
        for (const app of ['claude', 'codex'] as const) {
          try {
            const [providersList, accountsList] = await Promise.all([
              ccSwitch.list(app).catch(() => []),
              ccSwitch.accounts(app).catch(() => [])
            ])
            const activeAccount = accountsList.find((item) => item.current)
            const activeProvider = providersList.find((item) => item.current)
            const label = activeAccount?.name ?? activeProvider?.name
            if (label) {
              next[app] = label
            }
          } catch {
            // Optional source enrichment only.
          }
        }
      }
      if (active) {
        setProviderSources(next)
      }
    }
    void loadSources()
    return () => {
      active = false
    }
  }, [host, epoch])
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
    const parts: string[] = []
    if (row.account) {
      parts.push(row.account)
    } else {
      const configured = providerSources[row.provider]
      const limitReading =
        row.provider === 'claude'
          ? rateLimits.claude
          : row.provider === 'codex'
            ? rateLimits.codex
            : row.provider === 'antigravity'
              ? rateLimits.antigravity
              : row.provider === 'muse'
                ? rateLimits.muse
                : null
      if (configured) {
        parts.push(configured)
      } else if (limitReading?.planType) {
        parts.push(limitReading.planType)
      } else if (limitReading?.usageMetadata?.credentialSource) {
        parts.push(limitReading.usageMetadata.credentialSource)
      }
    }
    if (row.source && !parts.includes(row.source)) {
      parts.push(row.source)
    }
    return parts.length > 0 ? parts.join(' · ') : t('t3Usage.source.logUnknown', 'Not reported')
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
        <Button variant="outline" size="sm" disabled={busy} onClick={() => refresh.current()}>
          {busy ? <LoadingSpinner className="size-4" /> : null}
          {t('t3Usage.source.refresh', 'Refresh usage')}
        </Button>
      </div>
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
        <div className="overflow-x-auto scrollbar-sleek">
          <table className="w-full text-left text-xs">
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
                  <td
                    className="max-w-44 truncate px-2 py-3 text-muted-foreground"
                    title={resolveSourceAccount(row)}
                  >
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
