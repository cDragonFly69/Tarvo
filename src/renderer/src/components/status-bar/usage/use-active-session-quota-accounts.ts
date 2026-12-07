import { useCallback, useEffect, useState } from 'react'
import { useAppStore } from '@/store/index'
import { HOST_SYSTEM_DEFAULT_USAGE_IDS } from '../../../../../shared/agent-accounts/host-system-default-usage'
import { subscriptionAccountId } from '../../../../../shared/cc-switch/cc-switch-subscriptions'

export type SessionQuotaAccountMatch = {
  accountId?: string | null
  email?: string | null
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
      void api
        .selection(activeSessionId)
        .then((selection) => {
          if (disposed) {
            return
          }
          const next: ActiveSessionQuotaAccounts = {}
          const email = selection.nativeAccount?.email?.trim() || null
          if (selection.route) {
            const app = selection.route.app
            const subId = subscriptionAccountId(selection.route.providerId)
            const accountId =
              subId === 'system' ? HOST_SYSTEM_DEFAULT_USAGE_IDS[app] : (subId ?? null)
            next[app] = { accountId, email }
          } else if (email) {
            // Native-account email without a CC Switch route can match any provider with that email.
            next.antigravity = { email }
            next.codex = { email }
            next.claude = { email }
          }
          setAccounts(next)
        })
        .catch(() => {
          if (!disposed) {
            setAccounts({})
          }
        })
    }

    sync()
    window.addEventListener('focus', sync)
    return () => {
      disposed = true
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
