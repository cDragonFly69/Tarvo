// The provider/account choices of the quota fallback card: each row names its CLI, shows official
// remaining quota or an API badge, and disables an exhausted 0% account.
import { Loader2 } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import type { ProviderSourceQuotaNumber } from '../native-chat/session/options/controls/provider-source-account-quota'
import {
  quotaFallbackAgentLabel,
  type QuotaFallbackProviderEntry
} from './bot-worker-quota-fallback-options'

export type QuotaFallbackProviderStatus = {
  quota: readonly ProviderSourceQuotaNumber[]
  remaining: number | null
  exhausted: boolean
  api: boolean
}

const PROVIDER_ROW =
  'flex w-full items-center justify-between gap-2 rounded-md border px-2 py-1.5 text-left text-xs transition-colors disabled:cursor-not-allowed'

export function quotaRemainingText(items: readonly ProviderSourceQuotaNumber[]): string {
  return items.map((item) => `${item.label} ${item.remainingPercent}%`).join(' · ')
}

export function BotWorkerQuotaFallbackProviderList({
  entries,
  selectedKey,
  locked,
  loading,
  error,
  blockAgent,
  statusOf,
  onSelect
}: {
  entries: readonly QuotaFallbackProviderEntry[]
  selectedKey: string | null
  locked: boolean
  loading: boolean
  error: string
  blockAgent: string | null
  statusOf: (entry: QuotaFallbackProviderEntry) => QuotaFallbackProviderStatus
  onSelect: (entry: QuotaFallbackProviderEntry) => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div
      role="radiogroup"
      aria-label={t('bots.quotaFallback.provider', 'Provider / account')}
      className="flex flex-col gap-1"
    >
      {entries.length === 0 && !loading ? (
        <button
          type="button"
          role="radio"
          aria-checked
          disabled={locked}
          className={cn(PROVIDER_ROW, 'border-ring bg-accent text-foreground')}
        >
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="truncate font-medium">
              {blockAgent
                ? quotaFallbackAgentLabel(blockAgent)
                : t('bots.quotaFallback.clientConfig', 'Client configuration')}
            </span>
          </span>
          <span className="shrink-0 text-2xs text-muted-foreground">
            {t('bots.quotaFallback.client', 'Client')}
          </span>
        </button>
      ) : null}
      {entries.map((entry) => {
        const status = statusOf(entry)
        const selected = selectedKey === entry.key
        return (
          <button
            key={entry.key}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={locked || status.exhausted}
            onClick={() => onSelect(entry)}
            title={status.quota.length > 0 ? quotaRemainingText(status.quota) : undefined}
            className={cn(
              PROVIDER_ROW,
              selected
                ? 'border-ring bg-accent text-foreground'
                : 'border-border bg-background text-foreground hover:bg-accent',
              status.exhausted && 'bg-muted opacity-50'
            )}
          >
            <span className="flex min-w-0 items-center gap-1.5">
              <span className="truncate font-medium">{entry.provider.name}</span>
              <span className="shrink-0 rounded-sm bg-muted px-1 text-2xs text-muted-foreground">
                {quotaFallbackAgentLabel(entry.app)}
              </span>
            </span>
            {status.quota.length > 0 ? (
              <span
                className={cn(
                  'shrink-0 text-2xs font-semibold tabular-nums',
                  status.exhausted ? 'text-destructive' : 'text-status-success'
                )}
              >
                {status.remaining}%
              </span>
            ) : status.api ? (
              <span className="shrink-0 text-2xs font-medium text-muted-foreground">
                {t('bots.quotaFallback.api', 'API')}
              </span>
            ) : (
              <span className="shrink-0 text-2xs text-muted-foreground">—</span>
            )}
          </button>
        )
      })}
      {loading && entries.length === 0 ? (
        <p role="status" className="flex items-center gap-1.5 text-2xs text-muted-foreground">
          <Loader2 className="size-3 animate-spin" aria-hidden />
          {t('bots.quotaFallback.loadingProviders', 'Loading providers…')}
        </p>
      ) : null}
      {error && entries.length === 0 ? (
        <p role="alert" className="text-2xs text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  )
}
