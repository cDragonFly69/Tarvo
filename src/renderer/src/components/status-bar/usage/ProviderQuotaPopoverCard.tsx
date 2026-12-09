import React, { useState } from 'react'
import { ChevronRight, RefreshCw, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { recomputeOn } from '@/lib/recompute-on'
import {
  getProviderDisplayName,
  getUsageWindowSections
} from '../../../../../shared/agent-usage/display/usage-provider-windows'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import {
  countAvailableQuotaAccounts,
  hasAnySettledQuotaAccount,
  type ProviderQuotaAccountEntry
} from './provider-quota-ring-accounts'
import { ProviderQuotaMetricRows } from './ProviderQuotaMetricRows'
import { buildQuotaCardGroups } from './provider-quota-card-groups'
import {
  ProviderQuotaAccountsOverviewList,
  ProviderQuotaAccountSummaryHeader
} from './ProviderQuotaAccountControls'
import { formatTimeAgo, ProviderIcon } from './provider-usage-panel'
import { useResetCountdownClock } from './useResetCountdownClock'

export function ProviderQuotaPopoverCard({
  provider,
  accounts,
  isRefreshing,
  isSwitchingAccount = false,
  onRefresh,
  onClose,
  onManageProvider
}: {
  provider: ProviderRateLimits
  accounts: readonly ProviderQuotaAccountEntry[]
  isRefreshing: boolean
  isSwitchingAccount?: boolean
  onRefresh?: () => void
  onClose?: () => void
  onManageProvider?: (provider: ProviderRateLimits['provider']) => void
  onSwitchAccount?: (provider: ProviderRateLimits['provider'], accountId: string) => void
}): React.JSX.Element {
  const t = useTranslate()
  const [viewedAccountId, setViewedAccountId] = useState<string | null>(null)
  const [selectedGroup, setSelectedGroup] = useState('overview')
  const activeAccount = accounts.find((account) => account.isActive) ?? accounts[0]
  const viewedAccount = accounts.find((account) => account.id === viewedAccountId) ?? activeAccount
  const limits = viewedAccount?.rateLimits ?? provider
  const quotaGroups = buildQuotaCardGroups(limits, t)
  const matchedGroup =
    selectedGroup !== 'overview'
      ? quotaGroups.find((group) => group.id === selectedGroup)
      : undefined
  const overviewPoolGroup = matchedGroup?.id
  const overviewPoolLabel = matchedGroup?.title ?? undefined
  const now = useResetCountdownClock(
    getUsageWindowSections(limits).map((section) => section.window?.resetsAt)
  )
  const name = getProviderDisplayName(provider.provider)
  const availableCount = countAvailableQuotaAccounts(accounts)
  const showAvailableCount = accounts.length > 1 && hasAnySettledQuotaAccount(accounts)
  const updatedLabel =
    isRefreshing || limits.status === 'fetching'
      ? t('t3Providers.refreshing', 'Refreshing…')
      : limits.updatedAt > 0
        ? t('auto.components.status.bar.tooltip.updatedAgo', 'Updated {{time}}', {
            time: recomputeOn([now], () => formatTimeAgo(limits.updatedAt, t))
          })
        : t('auto.components.status.bar.tooltip.notYetUpdated', 'Not yet updated')
  const refreshLabel = t('auto.components.status.bar.StatusBar.c8857b40f7', 'Refresh usage data')
  const closeLabel = t('statusBar.quotaPopover.close', 'Close quota panel')

  return (
    <div
      data-provider-quota-card={provider.provider}
      aria-busy={isSwitchingAccount}
      className="w-full min-w-0 text-xs text-popover-foreground"
    >
      <div className="flex items-center justify-between gap-2 px-4 py-3">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <ProviderIcon provider={provider.provider} size={16} />
          <span className="text-sm font-semibold">{name}</span>
          {showAvailableCount ? (
            <span
              data-available-account-count={availableCount}
              className="shrink-0 text-2xs tabular-nums text-muted-foreground"
            >
              {t('statusBar.quotaPopover.availableAccounts', '{{count}} available', {
                count: availableCount
              })}
            </span>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          {onRefresh ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost-muted"
                  size="icon-sm"
                  disabled={isRefreshing}
                  onClick={onRefresh}
                  aria-label={refreshLabel}
                >
                  <RefreshCw
                    aria-hidden="true"
                    className={cn(
                      'size-4',
                      isRefreshing && 'animate-spin motion-reduce:animate-none'
                    )}
                  />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{refreshLabel}</TooltipContent>
            </Tooltip>
          ) : null}
          {onClose ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost-muted"
                  size="icon-sm"
                  onClick={onClose}
                  aria-label={closeLabel}
                >
                  <X aria-hidden="true" className="size-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{closeLabel}</TooltipContent>
            </Tooltip>
          ) : null}
        </div>
      </div>
      {viewedAccount ? (
        <ProviderQuotaAccountSummaryHeader account={viewedAccount} switching={isSwitchingAccount} />
      ) : null}
      <ProviderQuotaMetricRows
        key={viewedAccount?.id ?? provider.provider}
        limits={limits}
        now={now}
        selectedGroup={selectedGroup}
        onSelectedGroupChange={setSelectedGroup}
      />
      {accounts.length > 1 && viewedAccount ? (
        <ProviderQuotaAccountsOverviewList
          accounts={accounts}
          viewedAccountId={viewedAccount.id}
          preferredGroupId={overviewPoolGroup}
          poolLabel={overviewPoolLabel}
          onViewAccount={(id) => setViewedAccountId(id === activeAccount?.id ? null : id)}
        />
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 border-t border-border px-4 py-2 text-2xs text-muted-foreground">
        <span role="status">{updatedLabel}</span>
        {onManageProvider ? (
          <Button
            variant="ghost-muted"
            size="toolbar"
            className="-mr-2"
            onClick={() => onManageProvider(provider.provider)}
          >
            {t('modelRoute.manageProviders', 'Manage providers')}
            <ChevronRight aria-hidden="true" className="size-3.5" />
          </Button>
        ) : null}
      </div>
    </div>
  )
}
