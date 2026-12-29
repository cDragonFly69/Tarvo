import React, { useState } from 'react'
import { Check, ChevronDown, Plus, RefreshCw, X } from 'lucide-react'
import { ProviderIcon } from '@/components/status-bar/usage/provider-usage-panel'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { getProviderDisplayName } from '../../../../../shared/agent-usage/display/usage-provider-windows'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { ProviderQuotaAccountEntry } from '@/components/status-bar/usage/provider-quota-ring-accounts'
import {
  AccountAvatar,
  AccountQuotaBars,
  resolvePrimaryRemainingPercent,
  splitAccountDisplay
} from './SidebarAccountPopoverParts'
import {
  groupAccountsByWeeklyQuota,
  LOW_QUOTA_THRESHOLD_PERCENT,
  type SidebarAccountListEntry
} from './sidebar-account-weekly-quota'
import { SIDEBAR_ADD_ACCOUNT_PROVIDERS } from './sidebar-account-presence'

type Provider = ProviderRateLimits['provider']
type SwitchProps = {
  providers: readonly ProviderRateLimits[]
  activeProvider: Provider | undefined
  accountsByProvider: Partial<Record<Provider, readonly ProviderQuotaAccountEntry[]>>
  now: number
  isRefreshing: boolean
  isSwitching: boolean
  onRefresh: () => void
  onSwitchAccount: (provider: ProviderRateLimits['provider'], accountId: string) => void
  onAddAccount: (provider: ProviderRateLimits['provider']) => void
  onClose?: () => void
}

export function SidebarAccountSwitchView(props: SwitchProps): React.JSX.Element {
  const t = useTranslate()
  const [collapsedProviders, setCollapsedProviders] = useState<readonly Provider[]>([])
  const [addChooserOpen, setAddChooserOpen] = useState(false)
  const visibleProviders = props.providers.filter(
    ({ provider }) => (props.accountsByProvider[provider]?.length ?? 0) > 0
  )
  const addAccountLabel = t('sidebar.accountSwitcher.addShort', 'Add account')
  const refreshLabel = t('t3Usage.source.refresh', 'Refresh usage')
  return (
    <div data-sidebar-account-switch-view="" className="p-3">
      <div className="flex items-center justify-between gap-2 pb-2">
        <span className="shrink-0 whitespace-nowrap text-[14px] font-semibold text-foreground">
          {t('sidebar.accountSwitcher.title', 'Switch Account')}
        </span>
        <div className="flex shrink-0 items-center gap-0.5">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                className="shrink-0 whitespace-nowrap"
                aria-label={addAccountLabel}
                aria-expanded={addChooserOpen}
                onClick={() => setAddChooserOpen((open) => !open)}
              >
                <Plus className="size-3.5" aria-hidden />
                {addAccountLabel}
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
                size="xs"
                className="shrink-0 whitespace-nowrap"
                aria-label={refreshLabel}
                disabled={props.isRefreshing}
                onClick={props.onRefresh}
              >
                <RefreshCw
                  className={cn('size-3.5', props.isRefreshing && 'animate-spin')}
                  aria-hidden
                />
                {t('sidebar.accountSwitcher.refreshShort', 'Refresh')}
              </Button>
            </TooltipTrigger>
            <TooltipContent side="top" sideOffset={4}>
              {refreshLabel}
            </TooltipContent>
          </Tooltip>
          {props.onClose && (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              className="size-6 shrink-0 px-0 text-muted-foreground hover:text-foreground"
              aria-label={t('common.close', 'Close')}
              data-sidebar-account-switch-close=""
              onClick={props.onClose}
            >
              <X className="size-3.5" aria-hidden />
            </Button>
          )}
        </div>
      </div>

      {addChooserOpen && (
        <div
          data-sidebar-account-add-providers=""
          className="flex shrink-0 flex-wrap gap-1.5 border-t border-border/60 py-2"
        >
          {SIDEBAR_ADD_ACCOUNT_PROVIDERS.map((provider) => {
            const providerLabel = getProviderDisplayName(provider)
            return (
              <Button
                key={provider}
                type="button"
                variant="outline"
                size="xs"
                data-add-account-provider={provider}
                aria-label={t('sidebar.accountSwitcher.addAccount', 'Add {{provider}} Account', {
                  provider: providerLabel
                })}
                className="gap-1.5"
                onClick={() => {
                  setAddChooserOpen(false)
                  props.onAddAccount(provider)
                }}
              >
                <ProviderIcon provider={provider} size={13} />
                {providerLabel}
              </Button>
            )
          })}
        </div>
      )}

      <div className="flex max-h-[min(70vh,520px,calc(var(--radix-popover-content-available-height)-4.5rem))] flex-col overflow-y-auto scrollbar-sleek">
        {visibleProviders.length === 0 && <EmptyAccounts />}
        {visibleProviders.map(({ provider }) => {
          const accounts = props.accountsByProvider[provider]
          const current = accounts?.find((entry) => entry.isActive)
          const remaining = current ? resolvePrimaryRemainingPercent(current.rateLimits) : null
          const open = !collapsedProviders.includes(provider)
          return (
            <section key={provider} className="shrink-0 border-t border-border/60">
              <button
                type="button"
                data-account-provider={provider}
                data-focused={provider === props.activeProvider || undefined}
                aria-expanded={open}
                onClick={() => {
                  setCollapsedProviders((current) =>
                    open ? [...current, provider] : current.filter((item) => item !== provider)
                  )
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2 py-2.5 text-xs data-focused:bg-primary/5 data-focused:ring-1 data-focused:ring-inset data-focused:ring-primary/15 hover:bg-accent"
              >
                <ProviderIcon provider={provider} size={16} />
                <span className="font-medium">{getProviderDisplayName(provider)}</span>
                <span className="rounded-full bg-muted px-1.5 text-2xs tabular-nums text-muted-foreground">
                  {accounts?.length ?? 0}
                </span>
                <span className="min-w-0 flex-1 truncate text-right text-2xs text-muted-foreground">
                  {current && splitAccountDisplay(current.label).primary}
                </span>
                {remaining !== null && <span className="tabular-nums text-2xs">{remaining}%</span>}
                <ChevronDown
                  aria-hidden
                  className={cn('size-3.5 shrink-0 text-muted-foreground', open && 'rotate-180')}
                />
              </button>
              {open &&
                (accounts?.length ? (
                  <AccountList
                    provider={provider}
                    providerAccounts={accounts}
                    now={props.now}
                    isSwitching={props.isSwitching}
                    onSwitchAccount={props.onSwitchAccount}
                  />
                ) : (
                  <EmptyAccounts />
                ))}
            </section>
          )
        })}
      </div>
    </div>
  )
}

function EmptyAccounts(): React.JSX.Element {
  const t = useTranslate()
  return (
    <div
      data-sidebar-account-empty=""
      className="shrink-0 rounded-lg border border-dashed border-border/70 px-3 py-4 text-center text-[11px] text-muted-foreground"
    >
      {t('sidebar.accountSwitcher.empty', 'Add an account or sign in from Settings.')}
    </div>
  )
}

function AccountList(
  props: Pick<SwitchProps, 'now' | 'isSwitching' | 'onSwitchAccount'> & {
    provider: Provider
    providerAccounts: readonly ProviderQuotaAccountEntry[]
  }
): React.JSX.Element {
  const t = useTranslate()

  const { available, exhausted } = groupAccountsByWeeklyQuota(props.providerAccounts)

  const renderAccountCard = ({
    account: entry,
    weekly
  }: SidebarAccountListEntry): React.JSX.Element => {
    const clickable = !entry.isActive && entry.canSwitch !== false && !props.isSwitching
    const fullLabel = entry.label || getProviderDisplayName(props.provider)
    const { primary, email } = splitAccountDisplay(fullLabel)
    const secondaryLine = email ?? entry.planType ?? null
    const primaryRemainingPercent = resolvePrimaryRemainingPercent(entry.rateLimits)
    const isLowQuota =
      primaryRemainingPercent !== null &&
      primaryRemainingPercent > 0 &&
      primaryRemainingPercent <= LOW_QUOTA_THRESHOLD_PERCENT
    const isWeeklyExhausted = weekly.status === 'exhausted'
    const isWeeklyLow = weekly.status === 'low'
    return (
      <div
        key={entry.id}
        role={clickable ? 'button' : undefined}
        tabIndex={clickable ? 0 : undefined}
        data-sidebar-account-card={entry.id}
        data-weekly-quota-status={weekly.status}
        onClick={() => {
          if (clickable) {
            props.onSwitchAccount(props.provider, entry.id)
          }
        }}
        onKeyDown={(event) => {
          if (clickable && (event.key === 'Enter' || event.key === ' ')) {
            event.preventDefault()
            props.onSwitchAccount(props.provider, entry.id)
          }
        }}
        className={cn(
          'flex shrink-0 flex-col gap-2 rounded-xl border px-2.5 py-2 transition-[background-color,border-color,opacity]',
          entry.isActive
            ? 'border-foreground/15 bg-foreground/[0.04]'
            : clickable
              ? 'cursor-pointer border-transparent hover:border-border/80 hover:bg-accent/60'
              : 'border-transparent',
          isLowQuota && 'opacity-65 hover:opacity-100',
          isWeeklyExhausted &&
            'border-destructive/30 bg-destructive/[0.03] opacity-80 hover:border-destructive/50 hover:opacity-100',
          isWeeklyExhausted && clickable && 'cursor-pointer'
        )}
      >
        <div className="flex items-start gap-2.5">
          <span className={cn('shrink-0', isWeeklyExhausted && 'opacity-85 grayscale-[45%]')}>
            <AccountAvatar entry={entry} size="md" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 items-center gap-1.5">
              <span
                className="truncate text-[13px] font-semibold leading-tight text-foreground"
                title={primary || getProviderDisplayName(props.provider)}
              >
                {primary || getProviderDisplayName(props.provider)}
              </span>
              {isWeeklyExhausted ? (
                <span
                  data-weekly-exhausted-badge=""
                  className="inline-flex shrink-0 items-center gap-1 rounded-full border border-destructive/30 bg-destructive/10 px-1.5 py-0.5 text-3xs leading-none font-semibold whitespace-nowrap text-destructive"
                >
                  <span aria-hidden className="size-1.5 rounded-full bg-current" />
                  {t('sidebar.accountSwitcher.weeklyExhausted', 'Weekly exhausted')}
                </span>
              ) : isWeeklyLow ? (
                <span
                  data-weekly-low-badge=""
                  className="inline-flex shrink-0 items-center rounded-full border border-transparent bg-status-warning-background px-1.5 py-0.5 text-3xs leading-none font-semibold whitespace-nowrap text-status-warning-text"
                >
                  {t('sidebar.accountSwitcher.lowQuotaBadge', 'Low quota')}
                </span>
              ) : null}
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
                {t('sidebar.accountSwitcher.lowQuotaRemaining', '{{percent}}% left', {
                  percent: primaryRemainingPercent
                })}
              </span>
            ) : null}
            {entry.isActive ? (
              <Check
                className="size-4 shrink-0 text-foreground/70"
                strokeWidth={2.25}
                aria-hidden
              />
            ) : null}
          </div>
        </div>
        <AccountQuotaBars rateLimits={entry.rateLimits} now={props.now} />
      </div>
    )
  }

  return (
    <div
      data-sidebar-account-list=""
      data-account-list-count={props.providerAccounts.length}
      className="flex shrink-0 flex-col gap-1.5"
    >
      {available.map(renderAccountCard)}
      {exhausted.length > 0 ? (
        <>
          <div
            data-weekly-exhausted-divider=""
            data-weekly-exhausted-count={exhausted.length}
            className="flex shrink-0 items-center gap-2 px-0.5 pt-1 text-[11px] leading-4 font-semibold text-destructive"
          >
            <span aria-hidden className="h-px flex-1 bg-destructive/25" />
            <span>
              {t(
                'sidebar.accountSwitcher.weeklyExhaustedGroup',
                'Weekly quota exhausted ({{count}})',
                { count: exhausted.length }
              )}
            </span>
            <span aria-hidden className="h-px flex-1 bg-destructive/25" />
          </div>
          {exhausted.map(renderAccountCard)}
        </>
      ) : null}
    </div>
  )
}
