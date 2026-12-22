import { User } from 'lucide-react'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import type { QuotaSwitchAccountItem } from './quota-switch-model'
import { formatAccountResetLabel, quotaBarToneClass } from './quota-switch-store-items'

function accountQuotaText(
  account: QuotaSwitchAccountItem,
  exhaustedLabel: string,
  uncheckedLabel: string,
  t: Translate
): string {
  if (account.exhausted) {
    return account.remainingPercent !== null ? `${account.remainingPercent}%` : exhaustedLabel
  }
  if (
    account.sessionRemainingPercent !== null &&
    account.sessionRemainingPercent !== undefined &&
    account.weeklyRemainingPercent !== null &&
    account.weeklyRemainingPercent !== undefined
  ) {
    return t(
      'components.native-chat.quotaSwitch.sessionAndWeeklyRemaining',
      '5h {{session}}% · Wk {{weekly}}%',
      {
        session: account.sessionRemainingPercent,
        weekly: account.weeklyRemainingPercent
      }
    )
  }
  if (account.remainingPercent !== null) {
    return `${account.remainingPercent}%`
  }
  return uncheckedLabel
}

export function QuotaSwitchAccountsTab({
  accounts,
  recommendedId,
  effectiveSelectedId,
  searchQuery,
  onSelectAccount
}: {
  accounts: readonly QuotaSwitchAccountItem[]
  recommendedId: string | null
  effectiveSelectedId: string | null
  searchQuery: string
  onSelectAccount: (id: string) => void
}): React.JSX.Element {
  const t = useTranslate()
  const exhaustedLabel = t('components.native-chat.quotaSwitch.exhausted', 'Exhausted')
  const uncheckedLabel = t('components.native-chat.quotaSwitch.unchecked', 'Unchecked')

  if (accounts.length === 0) {
    return (
      <div className="px-3 py-6 text-center text-xs text-muted-foreground">
        {searchQuery
          ? t(
              'components.native-chat.quotaSwitch.emptyAccountsSearch',
              'No matching accounts found'
            )
          : t(
              'components.native-chat.quotaSwitch.emptyAccounts',
              'No other accounts available yet'
            )}
      </div>
    )
  }

  return (
    <div
      role="listbox"
      aria-label={t('components.native-chat.quotaSwitch.tabAccounts', 'Switch account')}
      className="space-y-1"
    >
      {accounts.map((account) => {
        const isRecommended = !account.exhausted && account.id === recommendedId
        const isSelected = !account.exhausted && account.id === effectiveSelectedId
        const resetLabel = formatAccountResetLabel(account, t)
        const progressWidth =
          account.remainingPercent !== null
            ? `${Math.max(0, Math.min(100, account.remainingPercent))}%`
            : '0%'
        return (
          <button
            key={account.id}
            type="button"
            role="option"
            aria-selected={isSelected}
            aria-disabled={account.exhausted}
            disabled={account.exhausted}
            data-quota-account-id={account.id}
            onClick={() => {
              if (!account.exhausted) {
                onSelectAccount(account.id)
              }
            }}
            className={cn(
              'flex w-full items-center justify-between gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors duration-100',
              account.exhausted
                ? 'cursor-not-allowed opacity-55'
                : isSelected
                  ? 'bg-accent/80 ring-1 ring-primary/40'
                  : 'hover:bg-accent/50'
            )}
          >
            <div className="flex min-w-0 flex-1 items-center gap-2.5">
              {account.avatarUrl ? (
                <img
                  src={account.avatarUrl}
                  alt=""
                  className="size-7 shrink-0 rounded-full object-cover"
                />
              ) : (
                <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-medium text-muted-foreground">
                  {account.name.slice(0, 1).toUpperCase() || (
                    <User aria-hidden="true" className="size-3.5" />
                  )}
                </span>
              )}
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="truncate text-xs font-medium text-foreground">
                    {account.name}
                  </span>
                  {isRecommended ? (
                    <span className="shrink-0 rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium leading-none text-emerald-700 dark:text-emerald-300">
                      {t('components.native-chat.quotaSwitch.recommended', 'Recommended')}
                    </span>
                  ) : null}
                  {account.exhausted ? (
                    <span className="shrink-0 rounded-full bg-destructive/15 px-1.5 py-0.5 text-[10px] font-medium leading-none text-destructive">
                      {exhaustedLabel}
                    </span>
                  ) : null}
                </div>
                <p className="truncate text-[11px] text-muted-foreground">
                  {account.email || account.provider}
                </p>
              </div>
            </div>

            <div className="flex shrink-0 flex-col items-end gap-1">
              <span className="text-[11px] font-medium tabular-nums text-foreground">
                {accountQuotaText(account, exhaustedLabel, uncheckedLabel, t)}
              </span>
              <div className="h-1 w-14 overflow-hidden rounded-full bg-muted">
                <div
                  className={cn(
                    'h-full rounded-full transition-all duration-200',
                    quotaBarToneClass(account.remainingPercent, account.exhausted)
                  )}
                  style={{ width: progressWidth }}
                />
              </div>
              {resetLabel ? (
                <span className="text-[10px] tabular-nums text-muted-foreground">{resetLabel}</span>
              ) : null}
            </div>
          </button>
        )
      })}
    </div>
  )
}
