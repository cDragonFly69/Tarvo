import { useCallback, useEffect, useState } from 'react'
import { ExternalLink, Loader2, Plus, RefreshCw } from 'lucide-react'
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '../../../../store/index'
import { Badge } from '../../../ui/badge'
import { Button } from '../../../ui/button'
import {
  GROK_CLI_DOCS_URL,
  GROK_SYSTEM_DEFAULT_ACCOUNT_ID,
  type GrokManagedAccountSummary,
  type GrokRateLimitAccountsState
} from '../../../../../../shared/agent-accounts/grok/grok-managed-accounts'
import { normalizeUsagePercentageDisplay } from '../../../../../../shared/agent-usage/display/usage-percentage-display'
import type { GrokAccountStatus } from '../../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { SearchableSetting } from '../../section-layout/SearchableSetting'
import { openAppHttpLinkFromAnchor } from '@/lib/browser/navigation/app-http-link-open'
import { SettingsGroup } from '../../section-layout/SettingsGroup'
import { ACCOUNTS_SECTION_IDS } from '../accounts-search'
import { GrokAccountRow, GrokSystemDefaultRow } from './GrokAccountRow'
import { GrokRenameDialog, GrokRemoveDialog } from './GrokAccountDialogs'
import { GrokCliMissingNotice, GrokLoginProgress } from './GrokLoginNotices'

const EMPTY_ACCOUNTS: GrokRateLimitAccountsState = {
  accounts: [],
  activeAccountId: null,
  systemDefault: { hasAuth: false, email: null, userId: null, teamId: null, tokenFresh: false }
}

export function GrokAccountsSection(): React.JSX.Element {
  const t = useTranslate()
  const refreshGrokRateLimits = useAppStore((s) => s.refreshGrokRateLimits)
  const grokUsage = useAppStore((s) => s.rateLimits.grok)
  const display = normalizeUsagePercentageDisplay(
    useAppStore((state) => state.usagePercentageDisplay)
  )
  const [status, setStatus] = useState<GrokAccountStatus | null>(null)
  const [accountsState, setAccountsState] = useState<GrokRateLimitAccountsState>(EMPTY_ACCOUNTS)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [adding, setAdding] = useState(false)
  const [cliMissing, setCliMissing] = useState(false)
  const [loginLink, setLoginLink] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busyAccountId, setBusyAccountId] = useState<string | null>(null)
  const [renameTarget, setRenameTarget] = useState<GrokManagedAccountSummary | null>(null)
  const [removeTarget, setRemoveTarget] = useState<GrokManagedAccountSummary | null>(null)

  const loadStatus = useCallback(async (): Promise<void> => {
    try {
      const [nextStatus, nextAccounts] = await Promise.all([
        window.api.grokAccounts.getStatus(),
        window.api.grokAccounts.list()
      ])
      setStatus(nextStatus)
      setAccountsState(nextAccounts)
    } catch (loadError) {
      console.error('Failed to load Grok account status:', loadError)
      setStatus({
        signedIn: false,
        email: null,
        teamId: null,
        tokenFresh: false,
        error: loadError instanceof Error ? loadError.message : 'Unable to read Grok sign-in'
      })
    } finally {
      setLoading(false)
    }
  }, [])

  // Usage refreshes can change sign-in state; reload status on arrival.
  useEffect(() => {
    void loadStatus()
  }, [loadStatus, grokUsage?.updatedAt])

  useEffect(() => {
    const unsubscribe = window.api.grokAccounts.onLoginStateChanged?.((state) => {
      if (state.status === 'running') {
        setLoginLink(state.authUrl ?? null)
      }
    })
    return () => unsubscribe?.()
  }, [])

  const activeAccountId = accountsState.activeAccountId
  const systemDefaultActive = activeAccountId === null
  const systemDefault = accountsState.systemDefault

  const handleRefresh = async (): Promise<void> => {
    setRefreshing(true)
    try {
      await refreshGrokRateLimits()
      await loadStatus()
    } finally {
      setRefreshing(false)
    }
  }

  const handleAddAccount = async (): Promise<void> => {
    if (adding) {
      return
    }
    setAdding(true)
    setCliMissing(false)
    setLoginLink(null)
    setError(null)
    try {
      const result = await window.api.grokAccounts.add()
      setAccountsState(result.state)
      if (result.outcome === 'cliMissing') {
        setCliMissing(true)
      } else if (result.outcome === 'failed') {
        setError(result.error)
      } else if (result.outcome === 'added') {
        await refreshGrokRateLimits()
        await loadStatus()
      }
    } catch (addError) {
      setError(addError instanceof Error ? addError.message : 'Grok sign-in failed.')
    } finally {
      setAdding(false)
    }
  }

  const handleCancelLogin = async (): Promise<void> => {
    try {
      await window.api.grokAccounts.cancelLogin()
    } finally {
      setAdding(false)
      setLoginLink(null)
    }
  }

  const runAccountAction = async (
    accountId: string,
    operation: () => Promise<GrokRateLimitAccountsState>
  ): Promise<void> => {
    setBusyAccountId(accountId)
    try {
      const next = await operation()
      setAccountsState(next)
      await refreshGrokRateLimits()
      await loadStatus()
    } catch (actionError) {
      setError(
        actionError instanceof Error ? actionError.message : 'Could not update Grok accounts.'
      )
    } finally {
      setBusyAccountId(null)
    }
  }

  const handleUseAccount = (account: GrokManagedAccountSummary): void => {
    void runAccountAction(account.id, () =>
      window.api.grokAccounts.select({ accountId: account.id })
    )
  }

  const handleUseSystemDefault = (): void => {
    void runAccountAction(GROK_SYSTEM_DEFAULT_ACCOUNT_ID, () =>
      window.api.grokAccounts.select({ accountId: null })
    )
  }

  const handleSaveRename = (displayName: string | null): void => {
    const target = renameTarget
    setRenameTarget(null)
    if (!target) {
      return
    }
    void runAccountAction(target.id, () =>
      window.api.grokAccounts.rename({ accountId: target.id, displayName })
    )
  }

  const handleConfirmRemove = (): void => {
    const target = removeTarget
    setRemoveTarget(null)
    if (!target) {
      return
    }
    void runAccountAction(target.id, () => window.api.grokAccounts.remove({ accountId: target.id }))
  }

  const usageWindow = grokUsage?.weekly ?? grokUsage?.monthly ?? null
  const signedIn = status?.signedIn === true
  const tokenFresh = status?.tokenFresh === true

  return (
    <div id={ACCOUNTS_SECTION_IDS.grok} className="scroll-mt-6">
      <SettingsGroup
        title={
          <span className="flex items-center gap-2">
            <AgentIcon agent="grok" size={16} />
            {t('auto.components.settings.GrokAccountsSection.a1b2c3d4e5', 'Grok (xAI)')}
          </span>
        }
        description={t(
          'grokAccounts.section.description',
          'Sign in to one or more Grok accounts and switch between them any time. Tavro keeps each sign-in in its own folder and remembers which one is in use.'
        )}
        action={
          <span className="inline-flex items-center gap-1">
            <Button
              variant="outline"
              size="xs"
              disabled={refreshing}
              onClick={() => void handleRefresh()}
            >
              {refreshing ? (
                <Loader2 className="size-3 animate-spin" />
              ) : (
                <RefreshCw className="size-3" />
              )}
              {t('auto.components.settings.GrokAccountsSection.3325d996cb', 'Refresh usage')}
            </Button>
            <Button size="xs" disabled={adding} onClick={() => void handleAddAccount()}>
              {adding ? <Loader2 className="size-3 animate-spin" /> : <Plus className="size-3" />}
              {t('grokAccounts.addAccount', 'Add account')}
            </Button>
            <a
              href={GROK_CLI_DOCS_URL}
              target="_blank"
              onClick={openAppHttpLinkFromAnchor}
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-1 text-xs text-muted-foreground hover:text-foreground"
            >
              {t('auto.components.settings.GrokAccountsSection.0d8e77bc40', 'Grok CLI docs')}
              <ExternalLink className="size-3" />
            </a>
          </span>
        }
        wrapAction
      >
        {loading ? (
          <div className="flex items-center gap-2 py-3 text-xs text-muted-foreground">
            <Loader2 className="size-3 animate-spin" />
            {t('auto.components.settings.GrokAccountsSection.ad47a33f72', 'Loading…')}
          </div>
        ) : (
          <div className="space-y-2 py-3">
            {error ? <p className="text-xs text-destructive">{error}</p> : null}
            {adding ? (
              <GrokLoginProgress loginLink={loginLink} onCancel={() => void handleCancelLogin()} />
            ) : null}
            {cliMissing ? <GrokCliMissingNotice /> : null}

            <div data-grok-account-list="" className="space-y-2">
              {!systemDefaultActive && systemDefault.hasAuth ? (
                <GrokSystemDefaultRow
                  busy={busyAccountId !== null}
                  email={systemDefault.email}
                  tokenFresh={systemDefault.tokenFresh}
                  onSelect={handleUseSystemDefault}
                />
              ) : null}
              {accountsState.accounts.map((account) => (
                <GrokAccountRow
                  key={account.id}
                  account={account}
                  active={account.id === activeAccountId}
                  busy={busyAccountId === account.id || adding}
                  display={display}
                  usage={account.id === activeAccountId ? grokUsage : null}
                  onSelect={() => handleUseAccount(account)}
                  onRename={() => setRenameTarget(account)}
                  onRemove={() => setRemoveTarget(account)}
                />
              ))}
              {activeAccountId === null ? (
                <GrokSystemDefaultRow
                  busy={busyAccountId !== null}
                  email={systemDefault.email}
                  tokenFresh={systemDefault.tokenFresh}
                  active
                  onSelect={handleUseSystemDefault}
                />
              ) : null}
              {accountsState.accounts.length === 0 && !systemDefault.hasAuth && !adding ? (
                <p
                  data-grok-accounts-empty=""
                  className="rounded-xl border border-dashed border-border/70 px-3.5 py-4 text-[11px] text-muted-foreground"
                >
                  {t(
                    'grokAccounts.empty',
                    'No Grok accounts yet. Press Add account to sign in to your first one.'
                  )}
                </p>
              ) : null}
            </div>

            {usageWindow && systemDefaultActive ? (
              <GrokUsageSummary
                usageWindow={usageWindow}
                weekly={grokUsage?.weekly === usageWindow}
              />
            ) : null}

            {systemDefaultActive && !signedIn && !systemDefault.hasAuth && status?.error ? (
              <p className="text-xs text-destructive">{status.error}</p>
            ) : null}
            {systemDefaultActive && signedIn && !tokenFresh ? (
              <p className="text-xs text-muted-foreground">
                {t(
                  'auto.components.settings.GrokAccountsSection.f08c41de73',
                  'Session expired — run grok on the computer running Tavro and wait for it to start. If prompted, complete sign-in, then click Refresh usage. No chat message is needed.'
                )}
              </p>
            ) : null}
          </div>
        )}
      </SettingsGroup>

      <GrokRenameDialog
        target={renameTarget}
        onClose={() => setRenameTarget(null)}
        onSave={handleSaveRename}
      />
      <GrokRemoveDialog
        target={removeTarget}
        onClose={() => setRemoveTarget(null)}
        onConfirm={handleConfirmRemove}
      />
    </div>
  )
}

function GrokUsageSummary({
  usageWindow,
  weekly
}: {
  usageWindow: { usedPercent: number; resetDescription?: string | null }
  weekly: boolean
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <SearchableSetting
      title={
        weekly
          ? t('auto.components.settings.GrokAccountsSection.a8f3e2c1b4', 'Weekly credits')
          : t('auto.components.settings.GrokAccountsSection.e6dadc1e2b', 'Monthly usage')
      }
      description={t(
        'grokAccounts.usage.description',
        'Same weekly credit figure the grok /usage screen shows.'
      )}
      keywords={['grok', 'xai', 'usage', 'credits', 'oauth']}
      className="py-3"
    >
      <div className="flex items-center gap-2 text-xs">
        <Badge variant="secondary" className="tabular-nums">
          {Math.round(usageWindow.usedPercent)}%
        </Badge>
        {usageWindow.resetDescription ? (
          <span className="text-muted-foreground">
            {t('auto.components.settings.GrokAccountsSection.c6d1a8f4e2', 'Resets {{when}}', {
              when: usageWindow.resetDescription
            })}
          </span>
        ) : null}
      </div>
    </SearchableSetting>
  )
}
