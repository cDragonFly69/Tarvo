import { useCallback, useEffect, useRef, useState } from 'react'
import { useAppStore } from '@/store/index'
import { useStructuredAgentSessionLaunchLifecycle } from '@/lib/agent-session/launch/structured-agent-session-launch-registry'
import { subscribeCcSwitchSelection } from '@/hooks/use-cc-switch-providers'
import { resolveSessionProviderDisplay } from '@/components/native-chat/session/options/controls/provider-auth-mode'
import type { CcSwitchSelection } from '../../../../../shared/cc-switch/cc-switch-types'
import { HOST_SYSTEM_DEFAULT_USAGE_IDS } from '../../../../../shared/agent-accounts/host-system-default-usage'
import { subscriptionAccountId } from '../../../../../shared/cc-switch/cc-switch-subscriptions'
import {
  pendingProviderAccountQuotaMatch,
  subscribeProviderAccountSync
} from '@/lib/provider-accounts/provider-account-sync'
import {
  selectActiveAgentSessionId,
  selectActiveAgentSessionTarget
} from '@/lib/provider-accounts/active-session-provider-account-sync'

export type SessionQuotaAccountMatch = {
  apiProvider?: { id: string; label: string }
  accountId?: string | null
  email?: string | null
}

export function sessionQuotaAccounts(selection: CcSwitchSelection): ActiveSessionQuotaAccounts {
  const app = selection.route?.app ?? (selection.nativeAccount ? 'codex' : undefined)
  if (!app) {
    return {}
  }
  const { effectiveProviderId, providerLabel, apiProvider } = resolveSessionProviderDisplay({
    currentClientApp: app,
    selection,
    providers: []
  })
  if (apiProvider) {
    return {
      [app]: {
        apiProvider: { id: effectiveProviderId ?? 'api-key', label: providerLabel ?? 'API' }
      }
    }
  }
  const subId = effectiveProviderId ? subscriptionAccountId(effectiveProviderId) : undefined
  const accountId = subId === 'system' ? HOST_SYSTEM_DEFAULT_USAGE_IDS[app] : subId
  const email =
    selection.nativeAccount?.kind === 'account' ? selection.nativeAccount.email : undefined
  return accountId || email ? { [app]: { accountId, email } } : {}
}

export type ActiveSessionQuotaAccounts = Partial<
  Record<'antigravity' | 'codex' | 'claude', SessionQuotaAccountMatch>
>

const NO_ACCOUNTS: ActiveSessionQuotaAccounts = {}

function withPendingQuotaMatch(
  sessionId: string,
  selection: CcSwitchSelection
): ActiveSessionQuotaAccounts {
  const next = sessionQuotaAccounts(selection)
  const pending = pendingProviderAccountQuotaMatch(sessionId, selection)
  if (pending) {
    next[pending.provider] = {
      ...next[pending.provider],
      accountId: pending.accountId
    }
  }
  return next
}

/** Tracks the account bound to the currently focused agent-session tab in this window. */
export function useActiveSessionQuotaAccounts(): {
  activeSessionId: string | null
  activeAgent: string | null
  accounts: ActiveSessionQuotaAccounts
} {
  const activeSessionId = useAppStore(
    (state) => selectActiveAgentSessionTarget(state)?.sessionId ?? null
  )
  const activeAgent = useAppStore((state) => selectActiveAgentSessionTarget(state)?.agent ?? null)

  const worktreeId = useAppStore((state) => state.activeWorktreeId)
  const lifecycle = useStructuredAgentSessionLaunchLifecycle(
    worktreeId ?? '',
    activeSessionId ?? ''
  )
  const ready = lifecycle === null || lifecycle === 'published'
  const [snapshot, setSnapshot] = useState<{
    sessionId: string
    agent: string | null
    accounts: ActiveSessionQuotaAccounts
  } | null>(null)
  const accounts =
    ready && snapshot?.sessionId === activeSessionId && snapshot.agent === activeAgent
      ? snapshot.accounts
      : NO_ACCOUNTS
  const revision = useRef(0)

  useEffect(() => {
    const api = window.api?.ccSwitch
    if (!ready || !activeSessionId || typeof api?.selection !== 'function') {
      setSnapshot(null)
      return
    }
    const update = (selection: CcSwitchSelection): void => {
      setSnapshot({
        sessionId: activeSessionId,
        agent: activeAgent,
        accounts: withPendingQuotaMatch(activeSessionId, selection)
      })
    }
    let disposed = false
    const sync = (): void => {
      const currentSessionId = selectActiveAgentSessionId()
      if (!currentSessionId || currentSessionId !== activeSessionId) {
        return
      }
      const request = ++revision.current
      void api
        .selection(activeSessionId)
        .then((selection) => {
          if (!disposed && request === revision.current) {
            update(selection)
          }
        })
        .catch(() => {
          if (!disposed && request === revision.current) {
            setSnapshot(null)
          }
        })
    }

    const unsubscribeSelection = subscribeCcSwitchSelection((sessionId, selection) => {
      if (sessionId === activeSessionId) {
        revision.current++
        update(selection)
      }
    })
    const unsubscribeAccountSync = subscribeProviderAccountSync((event) => {
      if (event.kind === 'session-route-changed' && event.sessionId !== activeSessionId) {
        return
      }
      sync()
    })
    sync()
    window.addEventListener('focus', sync)
    return () => {
      disposed = true
      unsubscribeSelection()
      unsubscribeAccountSync()
      window.removeEventListener('focus', sync)
    }
  }, [activeSessionId, activeAgent, ready])

  return { activeSessionId, activeAgent, accounts }
}

export function useSystemDefaultQuotaEmails(
  hasCodex: boolean,
  hasClaude: boolean
): {
  emails: Partial<Record<'codex' | 'claude', string | null>>
  refresh: (app: 'codex' | 'claude') => void
} {
  const [emails, setEmails] = useState<Partial<Record<'codex' | 'claude', string | null>>>({})
  const refresh = useCallback((app: 'codex' | 'claude'): void => {
    const api = window.api?.ccSwitch
    if (!api) {
      return
    }
    void api
      .accounts(app)
      .then((providers) => {
        const system = providers.find((entry) => entry.id === 'account:system')
        const rawName = system?.name?.trim() || null
        const genericFallback = app === 'codex' ? 'ChatGPT' : 'Claude'
        const email = rawName && rawName !== genericFallback ? rawName : null
        setEmails((prev) => (prev[app] === email ? prev : { ...prev, [app]: email }))
      })
      .catch(() => {})
  }, [])
  useEffect(() => {
    if (hasCodex) {
      refresh('codex')
    }
  }, [hasCodex, refresh])
  useEffect(() => {
    if (hasClaude) {
      refresh('claude')
    }
  }, [hasClaude, refresh])
  return { emails, refresh }
}
