import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { callAntigravityAccounts } from '@/runtime/provider-accounts/sign-in/runtime-antigravity-accounts-client'
import { trackAntigravityAccountSwitch } from './antigravity-account-switch-gate'
import { forgetHostModelCatalogSnapshots } from '@/runtime/native-chat/model-catalogs/host-model-catalog-snapshots'
import { readModelMenuCatalog } from '@/runtime/native-chat/model-catalogs/model-menu-catalog-read'
import type { AntigravityAccountState } from '../../../../../../../shared/agent-accounts/antigravity/antigravity-account-types'
import type { AgentSessionModelCatalogResult } from '../../../../../../../shared/agent-session/agent-session-wire'
import type { AgentSessionModelOption } from '../../../../../../../shared/agent-session/options/model-catalog/agent-session-model-option'
import type {
  CcSwitchApp,
  CcSwitchCatalogError,
  CcSwitchNativeAccount,
  CcSwitchProvider
} from '../../../../../../../shared/cc-switch/cc-switch-types'

export type ModelRouteClientApp = CcSwitchApp | 'antigravity' | 'dsh'

export const ANTIGRAVITY_ACCOUNT_PREFIX = 'antigravity-account:'

export function antigravityModelsFromCatalog(
  result: AgentSessionModelCatalogResult | undefined
): AgentSessionModelOption[] {
  if (!result || result.origin === 'unknown') {
    return []
  }
  return result.models
}

export function antigravityAccountIdFromProviderId(providerId?: string): string | undefined {
  if (!providerId?.startsWith(ANTIGRAVITY_ACCOUNT_PREFIX)) {
    return undefined
  }
  const id = providerId.slice(ANTIGRAVITY_ACCOUNT_PREFIX.length)
  return id && id !== 'current' ? id : undefined
}

export function buildAntigravityProviders(state: AntigravityAccountState | null): {
  providers: CcSwitchProvider[]
  nativeAccount?: CcSwitchNativeAccount
} {
  if (!state) {
    return { providers: [] }
  }
  const activeId = state.selectedAccountId ?? state.activeAccountId
  const providers: CcSwitchProvider[] = state.accounts.map((account) => ({
    id: `${ANTIGRAVITY_ACCOUNT_PREFIX}${account.id}`,
    name: account.email?.trim() || account.subject?.trim() || 'Google Account',
    ...(account.avatarUrl !== undefined ? { avatarUrl: account.avatarUrl } : {}),
    ...(account.planType !== undefined ? { planType: account.planType } : {}),
    current: account.id === activeId,
    authentication: 'official',
    subscription: true,
    models: []
  }))
  const current = state.currentAccount
  if (providers.length === 0 && current && (current.email || current.subject)) {
    providers.push({
      id: `${ANTIGRAVITY_ACCOUNT_PREFIX}current`,
      name: current.email?.trim() || current.subject?.trim() || 'Google Account',
      ...(current.avatarUrl !== undefined ? { avatarUrl: current.avatarUrl } : {}),
      ...(current.planType !== undefined ? { planType: current.planType } : {}),
      current: true,
      authentication: 'official',
      subscription: true,
      models: []
    })
  }
  const nativeAccount: CcSwitchNativeAccount | undefined = state.chatAgySignedOut
    ? { kind: 'signed-out', source: 'next-turn' }
    : current
      ? current.email
        ? { kind: 'account', email: current.email, source: 'next-turn' }
        : current.authMethod === 'api-key'
          ? { kind: 'api-key', source: 'next-turn' }
          : { kind: 'unknown', source: 'next-turn' }
      : undefined
  return { providers, nativeAccount }
}

let cachedAntigravityAccountState: AntigravityAccountState | null = null
const antigravityAccountStateListeners = new Set<(state: AntigravityAccountState) => void>()

export function publishAntigravityAccountState(
  next: AntigravityAccountState,
  options?: { invalidateModels?: boolean }
): void {
  cachedAntigravityAccountState = next
  if (options?.invalidateModels) {
    forgetHostModelCatalogSnapshots({ kind: 'local' }, ['antigravity'])
  }
  for (const listener of antigravityAccountStateListeners) {
    listener(next)
  }
}

export function subscribeAntigravityAccountState(
  listener: (state: AntigravityAccountState) => void
): () => void {
  antigravityAccountStateListeners.add(listener)
  return () => {
    antigravityAccountStateListeners.delete(listener)
  }
}

export function resetAntigravityProviderSourcesCacheForTest(): void {
  cachedAntigravityAccountState = null
  antigravityAccountStateListeners.clear()
}

export function useAntigravityProviderSources(
  accountsEnabled: boolean,
  modelsEnabled: boolean = accountsEnabled
) {
  const [state, setState] = useState<AntigravityAccountState | null>(
    () => cachedAntigravityAccountState
  )
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [models, setModels] = useState<AgentSessionModelOption[]>([])
  const [modelsLoading, setModelsLoading] = useState(false)
  const [modelsError, setModelsError] = useState<CcSwitchCatalogError | null>(null)
  const [accountsRevision, setAccountsRevision] = useState(0)
  const [modelsRevision, setModelsRevision] = useState(0)
  const hasStateRef = useRef(cachedAntigravityAccountState !== null)
  const hasModelsRef = useRef(false)
  const selectRevisionRef = useRef(0)

  const refresh = useCallback((forceModels = true) => {
    setAccountsRevision((value) => value + 1)
    if (forceModels) {
      forgetHostModelCatalogSnapshots({ kind: 'local' }, ['antigravity'])
      setModelsRevision((value) => value + 1)
    }
  }, [])

  useEffect(() => {
    if (!accountsEnabled) {
      return
    }
    let disposed = false
    const readAccounts = () => {
      if (!hasStateRef.current) {
        setLoading(true)
      }
      void callAntigravityAccounts({ kind: 'local' }, { runtime: 'host' }, 'List')
        .then((next) => {
          if (!disposed) {
            cachedAntigravityAccountState = next
            hasStateRef.current = true
            setState(next)
            setError(null)
          }
        })
        .catch((cause: unknown) => {
          if (!disposed) {
            setError(cause instanceof Error ? cause.message : String(cause))
          }
        })
        .finally(() => {
          if (!disposed) {
            setLoading(false)
          }
        })
    }
    readAccounts()
    window.addEventListener('focus', readAccounts)
    const unsubscribeAccountState = subscribeAntigravityAccountState((next) => {
      if (!disposed) {
        hasStateRef.current = true
        setState(next)
        setError(null)
        setModelsRevision((value) => value + 1)
      }
    })
    return () => {
      disposed = true
      window.removeEventListener('focus', readAccounts)
      unsubscribeAccountState()
    }
  }, [accountsEnabled, accountsRevision])

  useEffect(() => {
    if (!modelsEnabled) {
      return
    }
    let disposed = false
    const controller = new AbortController()
    if (!hasModelsRef.current) {
      setModelsLoading(true)
    }
    void readModelMenuCatalog(
      { target: { kind: 'local' }, agent: 'antigravity' },
      true,
      controller.signal
    )
      .then((catalog) => {
        if (disposed) {
          return
        }
        const listed = antigravityModelsFromCatalog(catalog)
        if (listed.length > 0) {
          hasModelsRef.current = true
        }
        setModels(listed)
        setModelsError(listed.length === 0 && catalog?.unavailable ? 'unavailable' : null)
      })
      .catch(() => {
        if (!disposed) {
          setModelsError('network')
        }
      })
      .finally(() => {
        if (!disposed) {
          setModelsLoading(false)
        }
      })
    return () => {
      disposed = true
      controller.abort()
    }
  }, [modelsEnabled, modelsRevision])

  const selectAccount = useCallback(async (providerId?: string) => {
    const accountId = antigravityAccountIdFromProviderId(providerId)
    if (!accountId) {
      return
    }
    const requestRevision = ++selectRevisionRef.current
    let previousState: AntigravityAccountState | null = null
    setState((current) => {
      previousState = current
      if (!current) {
        return current
      }
      const targetAccount = current.accounts.find((entry) => entry.id === accountId)
      return {
        ...current,
        selectedAccountId: accountId,
        activeAccountId: accountId,
        ...(targetAccount
          ? {
              currentAccount: {
                email: targetAccount.email,
                subject: targetAccount.subject,
                avatarUrl: targetAccount.avatarUrl,
                authMethod: targetAccount.authMethod,
                identityKnown: Boolean(targetAccount.email || targetAccount.subject)
              }
            }
          : {})
      }
    })
    setError(null)
    try {
      const next = await trackAntigravityAccountSwitch(
        callAntigravityAccounts({ kind: 'local' }, { runtime: 'host' }, 'Select', accountId)
      )
      if (requestRevision !== selectRevisionRef.current) {
        return
      }
      publishAntigravityAccountState(next, { invalidateModels: true })
      setState(next)
      setError(null)
      setModelsRevision((value) => value + 1)
    } catch (cause: unknown) {
      if (requestRevision !== selectRevisionRef.current) {
        return
      }
      if (previousState) {
        setState(previousState)
      }
      setError(cause instanceof Error ? cause.message : String(cause))
      throw cause
    }
  }, [])

  /**
   * antigravity 的模型目录是账号级拉取的（一个账号一份），
   * 所以这里把它填进每个 provider 的 models。
   * 之前 providers[].models 被写死成 []，picker 以为“这个来源没有模型”，
   * 于是 antigravity 除了默认那几个什么都选不了。
   */
  const mapped = useMemo(() => {
    const built = buildAntigravityProviders(state)
    if (models.length === 0) {
      return built
    }
    const catalogModels = models.map((entry) => ({
      id: entry.id,
      label: entry.label,
      reasoningLevels: (entry.efforts ?? []).map((effort) => effort.value)
    }))
    return {
      ...built,
      providers: built.providers.map((provider) => ({
        ...provider,
        models: catalogModels
      }))
    }
  }, [state, models])
  const modelCatalog = useMemo(
    () => ({ models, loading: modelsLoading, error: modelsError, refresh }),
    [models, modelsLoading, modelsError, refresh]
  )
  return {
    providers: mapped.providers,
    nativeAccount: mapped.nativeAccount,
    activeProviderId:
      mapped.providers.find((entry) => entry.current)?.id ?? mapped.providers[0]?.id,
    modelCatalog,
    loading,
    error,
    refresh,
    selectAccount
  }
}
