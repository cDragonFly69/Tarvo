import { useCallback, useEffect, useRef, useState } from 'react'
import { useAppStore } from '@/store/index'
import { subscribeCcSwitchSelection } from '@/hooks/use-cc-switch-providers'
import { resolveSessionProviderDisplay } from '@/components/native-chat/session/options/controls/provider-auth-mode'
import type { CcSwitchSelection } from '../../../../../shared/cc-switch/cc-switch-types'
import { HOST_SYSTEM_DEFAULT_USAGE_IDS } from '../../../../../shared/agent-accounts/host-system-default-usage'
import { subscriptionAccountId } from '../../../../../shared/cc-switch/cc-switch-subscriptions'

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

function selectActiveAgentSessionId(): string | null {
  const state = useAppStore.getState()
  const worktreeId = state.activeWorktreeId
  if (!worktreeId) {
    return null
  }
  const groups = state.groupsByWorktree?.[worktreeId]
  const activeGroupId = state.activeGroupIdByWorktree?.[worktreeId]
  const focusedGroup =
    (activeGroupId ? groups?.find((group) => group.id === activeGroupId) : undefined) ??
    groups?.find((group) => Boolean(group.activeTabId))
  const tabId = focusedGroup?.activeTabId ?? state.activeTabId
  if (!tabId) {
    return null
  }
  const tab = state.unifiedTabsByWorktree?.[worktreeId]?.find((item) => item.id === tabId)
  return tab?.contentType === 'agent-session' && tab.entityId ? tab.entityId : null
}

/** Tracks the account bound to the currently focused agent-session tab in this window. */
export function useActiveSessionQuotaAccounts(): {
  activeSessionId: string | null
  accounts: ActiveSessionQuotaAccounts
} {
  const activeSessionId = useAppStore((state) => {
    const worktreeId = state.activeWorktreeId
    if (!worktreeId) {
      return null
    }
    const groups = state.groupsByWorktree?.[worktreeId]
    const activeGroupId = state.activeGroupIdByWorktree?.[worktreeId]
    const focusedGroup =
      (activeGroupId ? groups?.find((group) => group.id === activeGroupId) : undefined) ??
      groups?.find((group) => Boolean(group.activeTabId))
    const tabId = focusedGroup?.activeTabId ?? state.activeTabId
    if (!tabId) {
      return null
    }
    const tab = state.unifiedTabsByWorktree?.[worktreeId]?.find((item) => item.id === tabId)
    return tab?.contentType === 'agent-session' && tab.entityId ? tab.entityId : null
  })

  const [accounts, setAccounts] = useState<ActiveSessionQuotaAccounts>({})
  const revision = useRef(0)

  useEffect(() => {
    const api = window.api?.ccSwitch
    if (!activeSessionId || !api) {
      setAccounts({})
      return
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
            setAccounts(sessionQuotaAccounts(selection))
          }
        })
        .catch(() => {
          if (!disposed && request === revision.current) {
            setAccounts({})
          }
        })
    }

    const unsubscribe = subscribeCcSwitchSelection((sessionId, selection) => {
      if (sessionId === activeSessionId) {
        revision.current++
        setAccounts(sessionQuotaAccounts(selection))
      }
    })
    sync()
    window.addEventListener('focus', sync)
    return () => {
      disposed = true
      unsubscribe()
      window.removeEventListener('focus', sync)
    }
  }, [activeSessionId])

  return { activeSessionId, accounts }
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
