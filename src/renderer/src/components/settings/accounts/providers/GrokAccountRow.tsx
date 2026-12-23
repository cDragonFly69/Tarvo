import { Bookmark, Check, Loader2, Pencil, Trash2 } from 'lucide-react'
import type { GrokManagedAccountSummary } from '../../../../../../shared/agent-accounts/grok/grok-managed-accounts'
import { GROK_SYSTEM_DEFAULT_ACCOUNT_ID } from '../../../../../../shared/agent-accounts/grok/grok-managed-accounts'
import { getManagedAccountPrimaryLabel } from '../../../../../../shared/agent-accounts/managed-account-display-names'
import type { ProviderRateLimits } from '../../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { UsagePercentageDisplay } from '../../../../../../shared/agent-usage/display/usage-percentage-display'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { formatGrokResetWhen } from './grok-reset-when'
import { cn } from '@/lib/class-names'
import { Badge } from '../../../ui/badge'
import { Button } from '../../../ui/button'
import { UsageBar } from '@/components/status-bar/usage/usage-meter'

export type GrokAccountRowProps = {
  account: GrokManagedAccountSummary
  active: boolean
  busy: boolean
  display: UsagePercentageDisplay
  usage: ProviderRateLimits | null
  onSelect: () => void
  onRename: () => void
  onRemove: () => void
}

/** One saved Grok account: name, active badge, sign-in state and quota bar. */
export function GrokAccountRow({
  account,
  active,
  busy,
  display,
  usage,
  onSelect,
  onRename,
  onRemove
}: GrokAccountRowProps): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const label = getManagedAccountPrimaryLabel(account)
  const window = usage?.weekly ?? usage?.monthly ?? null
  const resetWhen = formatGrokResetWhen(window?.resetsAt, locale)
  const signedOut = account.needsSignIn === true
  return (
    <div
      data-grok-account-row={account.id}
      data-grok-account-active={active || undefined}
      className={cn(
        'flex w-full items-center justify-between gap-3 rounded-xl border px-3.5 py-3 text-left transition-colors',
        active
          ? 'border-blue-500/25 bg-blue-500/[0.08] dark:border-blue-400/20 dark:bg-[#1d2436]/90'
          : 'border-border/60 bg-muted/25 hover:border-border hover:bg-accent/45'
      )}
    >
      <button
        type="button"
        onClick={onSelect}
        disabled={busy || active}
        className="flex min-w-0 flex-1 items-center gap-3 text-left disabled:cursor-default"
      >
        <span
          aria-hidden="true"
          className="grid size-8 shrink-0 place-items-center rounded-full bg-gradient-to-br from-slate-500 to-zinc-700 text-xs font-semibold text-white"
        >
          {label.trim().slice(0, 1).toUpperCase() || 'G'}
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex min-w-0 items-center gap-2">
            <span className="truncate text-sm font-semibold tracking-tight">{label}</span>
            {active ? (
              <Badge
                variant="outline"
                className="h-5 shrink-0 rounded-full border-transparent bg-emerald-500/15 px-2 text-[11px] font-medium leading-none text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300"
              >
                {t('grokAccounts.row.inUse', 'In use')}
              </Badge>
            ) : null}
            {signedOut ? (
              <Badge
                variant="destructive"
                className="h-4 shrink-0 rounded-full px-1.5 text-[10px] font-medium leading-none"
              >
                {t('grokAccounts.row.needsSignIn', 'Sign in again')}
              </Badge>
            ) : account.tokenExpired ? (
              <Badge
                variant="secondary"
                className="h-4 shrink-0 rounded-full px-1.5 text-[10px] font-medium leading-none"
              >
                {t('grokAccounts.row.expired', 'Expired')}
              </Badge>
            ) : null}
          </span>
          <span className="truncate text-[11px] text-muted-foreground">
            {account.displayName ? account.email : null}
          </span>
          {active && window ? (
            <span className="flex items-center gap-2 text-[11px] text-muted-foreground">
              <UsageBar
                usedPercent={window.usedPercent}
                display={display}
                className="h-[5px] w-24"
              />
              <span className="tabular-nums">{Math.round(window.usedPercent)}%</span>
              {resetWhen ? (
                <span>{t('grokAccounts.row.resets', 'Resets {{when}}', { when: resetWhen })}</span>
              ) : null}
            </span>
          ) : null}
        </span>
      </button>
      <div className="flex shrink-0 items-center gap-1">
        {active ? (
          <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
            {busy ? (
              <Loader2 className="size-3 animate-spin" />
            ) : (
              <Check className="size-3" aria-hidden="true" />
            )}
            {t('grokAccounts.row.current', 'In use')}
          </span>
        ) : (
          <Button variant="outline" size="xs" disabled={busy} onClick={onSelect}>
            {t('grokAccounts.row.use', 'Use')}
          </Button>
        )}
        <Button
          variant="ghost"
          size="xs"
          aria-label={t('grokAccounts.row.rename', 'Rename')}
          disabled={busy}
          onClick={onRename}
          className="h-6 px-2 text-muted-foreground hover:text-foreground"
        >
          <Pencil className="size-3" />
        </Button>
        <Button
          variant="ghost"
          size="xs"
          aria-label={t('grokAccounts.row.remove', 'Remove')}
          disabled={busy}
          onClick={onRemove}
          className="h-6 px-2 text-muted-foreground hover:text-destructive"
        >
          <Trash2 className="size-3" />
        </Button>
      </div>
    </div>
  )
}

export function GrokSystemDefaultRow({
  busy,
  email,
  tokenFresh,
  active = false,
  onSelect
}: {
  busy: boolean
  email: string | null
  tokenFresh: boolean
  active?: boolean
  onSelect: () => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div
      data-grok-account-row={GROK_SYSTEM_DEFAULT_ACCOUNT_ID}
      data-grok-account-active={active || undefined}
      className={cn(
        'flex w-full items-center justify-between gap-3 rounded-xl border px-3.5 py-3 text-left transition-colors',
        active
          ? 'border-blue-500/25 bg-blue-500/[0.08] dark:border-blue-400/20 dark:bg-[#1d2436]/90'
          : 'border-border/60 bg-muted/25 hover:border-border hover:bg-accent/45'
      )}
    >
      <button
        type="button"
        onClick={onSelect}
        disabled={busy || active}
        className="flex min-w-0 flex-1 items-center gap-3 text-left disabled:cursor-default"
      >
        <Bookmark
          className={cn(
            'size-4 shrink-0',
            tokenFresh ? 'text-foreground' : 'text-muted-foreground'
          )}
        />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex min-w-0 items-center gap-2">
            <span className="truncate text-sm font-semibold tracking-tight">
              {t('grokAccounts.systemDefault.name', 'This computer’s Grok login')}
            </span>
            {active ? (
              <Badge
                variant="outline"
                className="h-5 shrink-0 rounded-full border-transparent bg-emerald-500/15 px-2 text-[11px] font-medium leading-none text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300"
              >
                {t('grokAccounts.row.inUse', 'In use')}
              </Badge>
            ) : null}
          </span>
          <span className="truncate text-[11px] text-muted-foreground">
            {email ?? t('grokAccounts.systemDefault.unknown', 'Signed in from the terminal')}
          </span>
        </span>
      </button>
      {active ? null : (
        <Button variant="outline" size="xs" disabled={busy} onClick={onSelect}>
          {t('grokAccounts.row.use', 'Use')}
        </Button>
      )}
    </div>
  )
}
