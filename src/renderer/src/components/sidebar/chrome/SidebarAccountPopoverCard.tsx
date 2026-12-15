import React, { useMemo } from 'react'
import { Check, Plus, RefreshCw, Settings, UserRound } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/class-names'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { getProviderDisplayName } from '../../../../../shared/agent-usage/display/usage-provider-windows'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { buildFlatQuotaMetrics } from '@/components/status-bar/usage/provider-quota-flat-metrics'
import { selectProviderQuotaRingPair } from '@/components/status-bar/usage/ProviderQuotaRing'
import type { ProviderQuotaAccountEntry } from '@/components/status-bar/usage/provider-quota-ring-accounts'
import { resolveQuotaVisualTier } from '@/components/status-bar/usage/quota-visual-spec'
import { formatResetsInCaption } from '@/components/status-bar/usage/usage-reset-caption'

const LOW_QUOTA_THRESHOLD_PERCENT = 5

export function splitAccountDisplay(label: string): { primary: string; email: string | null } {
  const trimmed = label.trim()
  const parenMatch = /^(.+?)\s*\(([^()\s]+@[^()\s]+)\)$/.exec(trimmed)
  if (parenMatch) {
    return { primary: parenMatch[1]!.trim(), email: parenMatch[2]!.trim() }
  }
  const atIndex = trimmed.indexOf('@')
  if (atIndex > 0) {
    return { primary: trimmed.slice(0, atIndex), email: trimmed }
  }
  return { primary: trimmed, email: null }
}

function resolvePrimaryRemainingPercent(rateLimits: ProviderRateLimits): number | null {
  const pair = selectProviderQuotaRingPair(rateLimits)
  if (!pair.hasReading) {
    return null
  }
  const primaryUsed = pair.outerUsedPercent ?? pair.innerUsedPercent
  if (primaryUsed === null) {
    return null
  }
  return Math.max(0, Math.min(100, Math.round(100 - primaryUsed)))
}

function tierBarClass(remainingPercent: number | null): string {
  const tier = resolveQuotaVisualTier(remainingPercent)
  if (tier === 'green') {
    return 'bg-status-success'
  }
  if (tier === 'amber') {
    return 'bg-amber-500'
  }
  if (tier === 'low' || tier === 'critical-dashed') {
    return 'bg-destructive'
  }
  return 'bg-muted-foreground/40'
}

export function AccountAvatar({
  entry,
  size = 'md'
}: {
  entry: Pick<ProviderQuotaAccountEntry, 'label' | 'avatarUrl'>
  size?: 'sm' | 'md'
}): React.JSX.Element {
  const sizeClass = size === 'sm' ? 'size-6 text-[11px]' : 'size-8 text-xs'
  if (entry.avatarUrl) {
    return (
      <img
        src={entry.avatarUrl}
        alt=""
        className={cn('shrink-0 rounded-full object-cover ring-1 ring-border/70', sizeClass)}
      />
    )
  }
  const initial = entry.label.trim().charAt(0).toUpperCase()
  return (
    <span
      aria-hidden
      className={cn(
        'inline-grid shrink-0 place-items-center rounded-full bg-sky-500/15 font-semibold text-sky-700 ring-1 ring-border/60 dark:text-sky-300',
        sizeClass
      )}
    >
      {initial || <UserRound className="size-3.5" />}
    </span>
  )
}

function AccountQuotaBars({
  rateLimits,
  now
}: {
  rateLimits: ProviderRateLimits
  now: number
}): React.JSX.Element | null {
  const t = useTranslate()
  const locale = useIntlLocale()
  const metrics = useMemo(() => buildFlatQuotaMetrics(rateLimits, t, 3), [rateLimits, t])
  if (metrics.length === 0) {
    return null
  }
  return (
    <div className="flex flex-col gap-1.5 pl-[42px]">
      {metrics.map((metric) => {
        const pct =
          metric.remainingPercent === null
            ? null
            : Math.max(0, Math.min(100, Math.round(metric.remainingPercent)))
        const resetCaption = formatResetsInCaption(metric.resetsAt, now, locale, t)
        return (
          <div key={metric.key} className="flex flex-col gap-0.5">
            <div className="flex items-center justify-between gap-2 text-[11px] leading-4 text-muted-foreground">
              <span className="min-w-0 truncate" title={metric.rawLabel}>
                {metric.label}
              </span>
              <span className="shrink-0 tabular-nums">
                {pct !== null ? `${pct}%` : '—'}
                {resetCaption ? ` · ${resetCaption}` : ''}
              </span>
            </div>
            <div className="h-[3px] w-full overflow-hidden rounded-full bg-foreground/10 dark:bg-white/10">
              <div
                className={cn('h-full rounded-full transition-all', tierBarClass(pct))}
                style={{ width: `${pct ?? 0}%` }}
              />
            </div>
          </div>
        )
      })}
    </div>
  )
}

export function SidebarAccountPopoverCard({
  providers,
  activeProvider,
  providerAccounts,
  now,
  isRefreshing,
  isSwitching,
  onSelectProvider,
  onRefresh,
  onSwitchAccount,
  onAddAccount,
  onOpenSettings
}: {
  providers: readonly ProviderRateLimits[]
  activeProvider: ProviderRateLimits['provider']
  providerAccounts: readonly ProviderQuotaAccountEntry[]
  now: number
  isRefreshing: boolean
  isSwitching: boolean
  onSelectProvider: (provider: ProviderRateLimits['provider']) => void
  onRefresh: () => void
  onSwitchAccount: (provider: ProviderRateLimits['provider'], accountId: string) => void
  onAddAccount: (provider: ProviderRateLimits['provider']) => void
  onOpenSettings?: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const addAccountLabel = t('sidebar.accountSwitcher.addAccount', 'Add {{provider}} Account', {
    provider: getProviderDisplayName(activeProvider)
  })
  const refreshLabel = t('common.refresh', 'Refresh')

  return (
    <>
      <div className="flex items-center justify-between gap-2 pb-2">
        <span className="text-[14px] font-semibold text-foreground">
          {t('sidebar.accountSwitcher.title', 'Switch Account')}
        </span>
        <div className="flex items-center gap-0.5">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={addAccountLabel}
                onClick={() => onAddAccount(activeProvider)}
              >
                <Plus className="size-3.5" aria-hidden />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="top" sideOffset={4}>
              {addAccountLabel}
            </TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={refreshLabel}
                disabled={isRefreshing}
                onClick={onRefresh}
              >
                <RefreshCw className={cn('size-3.5', isRefreshing && 'animate-spin')} aria-hidden />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="top" sideOffset={4}>
              {refreshLabel}
            </TooltipContent>
          </Tooltip>
        </div>
      </div>

      {providers.length > 1 ? (
        <div className="mb-2.5 flex items-center gap-1 rounded-lg bg-muted/70 p-0.5">
          {providers.map((p) => {
            const active = p.provider === activeProvider
            return (
              <button
                key={p.provider}
                type="button"
                onClick={() => onSelectProvider(p.provider)}
                className={cn(
                  'flex-1 rounded-md px-2 py-1 text-xs font-medium transition-colors',
                  active
                    ? 'bg-background text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {getProviderDisplayName(p.provider)}
              </button>
            )
          })}
        </div>
      ) : null}

      <div className="scrollbar-sleek flex max-h-[420px] flex-col gap-1.5 overflow-y-auto">
        {providerAccounts.map((entry) => {
          const clickable = !entry.isActive && entry.canSwitch !== false && !isSwitching
          const fullLabel = entry.label || getProviderDisplayName(activeProvider)
          const { primary, email } = splitAccountDisplay(fullLabel)
          const secondaryLine = email ?? entry.planType ?? null
          const primaryRemainingPercent = resolvePrimaryRemainingPercent(entry.rateLimits)
          const isLowQuota =
            primaryRemainingPercent !== null &&
            primaryRemainingPercent <= LOW_QUOTA_THRESHOLD_PERCENT
          return (
            <div
              key={entry.id}
              role={clickable ? 'button' : undefined}
              tabIndex={clickable ? 0 : undefined}
              onClick={() => {
                if (clickable) {
                  onSwitchAccount(activeProvider, entry.id)
                }
              }}
              onKeyDown={(event) => {
                if (clickable && (event.key === 'Enter' || event.key === ' ')) {
                  event.preventDefault()
                  onSwitchAccount(activeProvider, entry.id)
                }
              }}
              className={cn(
                'flex flex-col gap-2 rounded-xl border px-2.5 py-2 transition-[background-color,border-color,opacity]',
                entry.isActive
                  ? 'border-foreground/[0.12] bg-foreground/[0.04] shadow-[inset_0_1px_0_rgba(255,255,255,0.7)] dark:border-white/[0.14] dark:bg-white/[0.06] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]'
                  : clickable
                    ? 'cursor-pointer border-transparent hover:border-border/80 hover:bg-accent/60'
                    : 'border-transparent',
                isLowQuota && 'opacity-65 hover:opacity-100'
              )}
            >
              <div className="flex items-start gap-2.5">
                <AccountAvatar entry={entry} size="md" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13px] font-semibold leading-tight text-foreground">
                    {primary || getProviderDisplayName(activeProvider)}
                  </div>
                  {secondaryLine ? (
                    <div className="mt-0.5 break-all text-[11px] leading-snug text-muted-foreground">
                      {secondaryLine}
                    </div>
                  ) : null}
                </div>
                <div className="flex shrink-0 items-center gap-1.5 pt-0.5">
                  {isLowQuota ? (
                    <span
                      data-low-quota-badge=""
                      className="text-[11px] font-medium tabular-nums text-destructive"
                    >
                      {t(
                        'sidebar.accountSwitcher.lowQuotaRemaining',
                        locale.startsWith('zh') ? '剩余 {{percent}}%' : '{{percent}}% left',
                        { percent: primaryRemainingPercent }
                      )}
                    </span>
                  ) : null}
                  {entry.isActive ? (
                    <Check
                      className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400"
                      strokeWidth={2.25}
                      aria-hidden
                    />
                  ) : null}
                </div>
              </div>
              <AccountQuotaBars rateLimits={entry.rateLimits} now={now} />
            </div>
          )
        })}
      </div>

      {onOpenSettings ? (
        <div className="mt-2.5 border-t border-border/70 pt-2">
          <button
            type="button"
            onClick={onOpenSettings}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          >
            <Settings className="size-3.5 shrink-0" aria-hidden />
            <span>{t('sidebar.accountSwitcher.settings', '设置')}</span>
          </button>
        </div>
      ) : null}
    </>
  )
}
