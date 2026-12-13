import { AlertCircle, Check, PlusCircle, Trash2, UserPlus } from 'lucide-react'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import type { AntigravityAccountState } from '../../../../../../shared/agent-accounts/antigravity/antigravity-account-types'
import { openAppHttpLinkFromAnchor } from '@/lib/browser/navigation/app-http-link-open'
import { Badge } from '../../../ui/badge'
import { TavroProfileAvatar } from '../../../tavro-profiles/TavroProfileAvatar'
import { Button } from '../../../ui/button'
import { AntigravityChatSignInFlowPanel } from '../../../provider-accounts/AntigravityChatSignInFlowPanel'
import type { AntigravityChatSignInControls } from '../../../provider-accounts/use-antigravity-chat-sign-in'

export type AntigravityAccountAction = 'List' | 'AddCurrent' | 'Select' | 'Remove'

/** agy's Google logins, which agy in the terminal and Google-account chats share: the current
 *  login, then saved accounts. With `signIn`, signing in and adding an account run in Tavro. */
export function AntigravityAgyAccountRows({
  state,
  error,
  busy,
  windowsHost,
  run,
  signIn
}: {
  state: AntigravityAccountState | null
  error: string | null
  busy: boolean
  windowsHost: boolean
  run: (action: AntigravityAccountAction, accountId?: string) => void
  /** This host's in-app agy sign-in; absent where Tavro can't run it (a WSL distro). */
  signIn?: AntigravityChatSignInControls
}): React.JSX.Element {
  const t = useTranslate()
  const signingIn = signIn?.ownFlow === true
  const accountBusy = busy || signIn?.signingIn === true
  const signInAlert = signIn?.alert ? <ActionError message={signIn.alert} /> : null
  const changed = Boolean(
    state?.selectedAccountId && state.activeAccountId !== state.selectedAccountId
  )
  const changedText = windowsHost
    ? t(
        'accounts.antigravity.windowsChanged',
        'The host default account changed. Select a saved account to apply it again.'
      )
    : t(
        'accounts.antigravity.changed',
        'The native account changed. Select a saved account again before launching agy.'
      )
  const terminalRows: React.ReactNode[] = []
  if (error) {
    terminalRows.push(
      state ? (
        <AntigravityAccountRow key="error" title={null} detail={<ActionError message={error} />} />
      ) : (
        <AntigravityAccountRow
          key="error"
          title={t('accounts.antigravity.loadFailed', "Couldn't load agy accounts")}
          detail={<ActionError message={error} />}
          actions={
            <Button size="xs" variant="outline" disabled={busy} onClick={() => run('List')}>
              {t('accounts.antigravity.retry', 'Retry')}
            </Button>
          }
        />
      )
    )
  } else if (!state) {
    terminalRows.push(
      <AntigravityAccountRow
        key="loading"
        title={t('accounts.antigravity.loading', 'Loading accounts…')}
      />
    )
  }
  if (signingIn) {
    terminalRows.push(
      <div key="signing-in" data-settings-row="" className="py-3">
        <AntigravityChatSignInFlowPanel
          signIn={signIn}
          title={
            <p className="text-sm font-medium">
              {t('accounts.antigravity.signInGoogle', 'Sign in with Google')}
            </p>
          }
        />
      </div>
    )
  } else if (state && !state.currentAccount) {
    terminalRows.push(
      <AntigravityAccountRow
        key="signed-out"
        title={t('accounts.antigravity.notSignedIn', 'Not signed in')}
        detail={
          <>
            {signInAlert ??
              (signIn ? (
                signIn.line
              ) : (
                <span>
                  {t('accounts.antigravity.runAgy', 'Run agy on this host to sign in')}
                  {' · '}
                  <a
                    className="text-foreground underline underline-offset-2"
                    href="https://antigravity.google/docs/cli/install/"
                    target="_blank"
                    onClick={openAppHttpLinkFromAnchor}
                    rel="noopener noreferrer"
                  >
                    {t('accounts.antigravity.signInHelp', 'Sign-in help')}
                  </a>
                </span>
              ))}
            {changed ? <span className="text-status-warning-text">{changedText}</span> : null}
          </>
        }
        actions={
          signIn ? (
            <Button size="xs" disabled={signIn.signInDisabled} onClick={signIn.start}>
              {signIn.action === 'retry'
                ? t('accounts.antigravity.retry', 'Retry')
                : t('accounts.antigravity.signInGoogle', 'Sign in with Google')}
            </Button>
          ) : undefined
        }
      />
    )
  } else if (state?.currentAccount && !state.activeAccountId) {
    const { email } = state.currentAccount
    terminalRows.push(
      <AntigravityAccountRow
        key="current"
        title={email ?? t('accounts.antigravity.currentLogin', 'Current agy login')}
        avatar={
          <TavroProfileAvatar
            name={email ?? ''}
            avatarUrl={state.currentAccount.avatarUrl}
            className="size-8"
          />
        }
        active
        detail={
          changed ? (
            <span className="text-status-warning-text">{changedText}</span>
          ) : email ? (
            t('accounts.antigravity.currentNotSaved', 'Current agy login · not saved')
          ) : (
            t('accounts.antigravity.noEmailNotSaved', "agy didn't report an email · not saved")
          )
        }
        actions={
          <Button
            size="xs"
            variant="outline"
            disabled={accountBusy}
            onClick={() => run('AddCurrent')}
          >
            {t('accounts.antigravity.saveShort', 'Save')}
          </Button>
        }
      />
    )
  }
  for (const account of state?.accounts ?? []) {
    const active = state?.activeAccountId === account.id
    terminalRows.push(
      <AntigravityAccountRow
        key={account.id}
        title={account.email ?? t('accounts.antigravity.saved', 'Saved Google account')}
        avatar={
          <TavroProfileAvatar
            name={account.email ?? ''}
            avatarUrl={account.avatarUrl}
            className="size-8"
          />
        }
        detail={account.avatarError ? <ActionError message={account.avatarError} /> : undefined}
        active={active}
        selectDisabled={accountBusy}
        onSelect={() => run('Select', account.id)}
        actions={
          active ? null : (
            <Button
              variant="ghost"
              size="xs"
              disabled={accountBusy}
              onClick={() => run('Remove', account.id)}
            >
              <Trash2 />
              {t('accounts.antigravity.remove', 'Remove')}
            </Button>
          )
        }
      />
    )
  }
  if (state?.currentAccount && !signingIn) {
    terminalRows.push(
      signIn ? (
        <div key="add-account" data-settings-row="" className="pt-2">
          {signInAlert ? <div className="mb-2 text-xs">{signInAlert}</div> : null}
          <Button
            type="button"
            variant="outline"
            disabled={busy || signIn.signInDisabled}
            onClick={signIn.addAccount}
            className="h-10 w-full justify-center gap-2 rounded-xl border-border/70 bg-muted/30 text-sm font-medium hover:bg-accent/60"
          >
            <PlusCircle className="size-4" />
            {t('accounts.antigravity.addGoogleAccount', 'Add Google Account')}
          </Button>
        </div>
      ) : (
        <div
          key="add-account"
          data-settings-row=""
          className="flex items-center gap-2 py-3 text-xs text-muted-foreground"
        >
          <UserPlus className="size-3.5 shrink-0" />
          <span>
            {t(
              'accounts.antigravity.addAccountHelp',
              'To add an account, run /logout in agy, sign in again, then Save it here.'
            )}
          </span>
        </div>
      )
    )
  }
  return <>{terminalRows}</>
}

function ActionError({ message }: { message: string }): React.JSX.Element {
  return (
    <span role="alert" className="flex items-center gap-1.5 text-destructive">
      <AlertCircle className="size-3.5 shrink-0" />
      {message}
    </span>
  )
}

/** A settings row whose label selects the account, like Codex's account rows. */
function AntigravityAccountRow({
  title,
  avatar,
  detail,
  active = false,
  actions,
  onSelect,
  selectDisabled
}: {
  title: string | null
  avatar?: React.ReactNode
  detail?: React.ReactNode
  active?: boolean
  actions?: React.ReactNode
  onSelect?: () => void
  selectDisabled?: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const label = (
    <>
      {title ? (
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate text-sm font-semibold tracking-tight">{title}</span>
          {active ? (
            <Badge
              variant="outline"
              className="h-5 shrink-0 rounded-full border-transparent bg-emerald-500/15 px-2 text-[11px] font-medium text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300"
            >
              {t('accounts.antigravity.active', 'Active')}
            </Badge>
          ) : null}
        </span>
      ) : null}
      {detail ? (
        <span
          className={cn(
            'flex min-w-0 flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground',
            title && 'mt-0.5'
          )}
        >
          {detail}
        </span>
      ) : null}
    </>
  )
  return (
    <div data-settings-row="" className="py-1">
      <div
        className={cn(
          'flex min-h-14 items-center justify-between gap-3 rounded-xl border px-3.5 py-3 transition-colors',
          active
            ? 'border-blue-500/25 bg-blue-500/[0.08] dark:border-blue-400/20 dark:bg-[#1d2436]/90'
            : 'border-border/60 bg-muted/25',
          onSelect && !selectDisabled && !active && 'hover:border-border hover:bg-accent/45'
        )}
      >
        {onSelect ? (
          <button
            type="button"
            onClick={onSelect}
            disabled={selectDisabled}
            className="flex min-w-0 flex-1 items-center gap-3 text-left disabled:cursor-default"
          >
            {avatar}
            <span className="min-w-0 flex-1">{label}</span>
          </button>
        ) : (
          <div className="flex min-w-0 flex-1 items-center gap-3">
            {avatar}
            <div className="min-w-0 flex-1">{label}</div>
          </div>
        )}
        <div className="flex shrink-0 items-center gap-2">
          {active ? (
            <Check
              aria-hidden="true"
              className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400"
              strokeWidth={2.25}
            />
          ) : null}
          {actions}
        </div>
      </div>
    </div>
  )
}
