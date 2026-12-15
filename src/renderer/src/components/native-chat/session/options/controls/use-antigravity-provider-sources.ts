import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { callAntigravityAccounts } from '@/runtime/provider-accounts/sign-in/runtime-antigravity-accounts-client'
import { trackAntigravityAccountSwitch } from './antigravity-account-switch-gate'
import { forgetHostModelCatalogSnapshots } from '@/runtime/native-chat/model-catalogs/host-model-catalog-snapshots'
import { readModelMenuCatalog } from '@/runtime/native-chat/model-catalogs/model-menu-catalog-read'
import type { AntigravityAccountState } from '../../../../../../../shared/agent-accounts/antigravity/antigravity-account-types'
import type { AgentSessionModelOption } from '../../../../../../../shared/agent-session/options/model-catalog/agent-session-model-option'
import type {
  CcSwitchApp,
  CcSwitchCatalogError,
  CcSwitchProvider
} from '../../../../../../../shared/cc-switch/cc-switch-types'

export type ModelRouteClientApp = CcSwitchApp | 'antigravity' | 'dsh'

import {
  antigravityModelsFromCatalog,
  antigravityAccountIdFromProviderId,
  buildAntigravityProviders
} from './antigravity-account-providers'
export {
  ANTIGRAVITY_ACCOUNT_PREFIX,
  antigravityAccountIdFromProviderId,
  antigravityModelsFromCatalog,
  buildAntigravityProviders
} from './antigravity-account-providers'

const accountModels = new Map<string, AgentSessionModelOption[]>()
let accountRevision = 0
let cachedAntigravityAccountState: AntigravityAccountState | null = null
const antigravityAccountStateListeners = new Set<(state: AntigravityAccountState) => void>()

export function publishAntigravityAccountState(
  next: AntigravityAccountState,
  options?: { invalidateModels?: boolean }
): void {
  accountRevision++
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
  accountModels.clear()
  accountRevision++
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
  const accountKey =
    state?.selectedAccountId ??
    state?.activeAccountId ??
    state?.currentAccount?.subject ??
    state?.currentAccount?.email
  const [switching, setSwitching] = useState(false)
  const [listing, setListing] = useState<{ key: string; models: AgentSessionModelOption[] } | null>(
    null
  )
  const models = useMemo(
    () =>
      accountKey
        ? listing?.key === accountKey
          ? listing.models
          : (accountModels.get(accountKey) ?? [])
        : [],
    [accountKey, listing]
  )
  const [modelsLoading, setModelsLoading] = useState(false)
  const [modelsError, setModelsError] = useState<CcSwitchCatalogError | null>(null)
  const [accountsRevision, setAccountsRevision] = useState(0)
  const [modelsRevision, setModelsRevision] = useState(0)
  const hasStateRef = useRef(cachedAntigravityAccountState !== null)
  const pendingAccount = useRef(false)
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
    const readRevision = { current: 0 }
    const readAccounts = () => {
      if (pendingAccount.current) {
        return
      }
      const revision = accountRevision
      const read = ++readRevision.current
      if (!hasStateRef.current) {
        setLoading(true)
      }
      void callAntigravityAccounts({ kind: 'local' }, { runtime: 'host' }, 'List')
        .then((next) => {
          if (
            !disposed &&
            read === readRevision.current &&
            revision === accountRevision &&
            !pendingAccount.current
          ) {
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
    if (!modelsEnabled || switching || !accountKey) {
      return
    }
    let disposed = false
    const controller = new AbortController()
    const revision = accountRevision
    setModelsLoading(true)
    setModelsError(null)
    void readModelMenuCatalog(
      { target: { kind: 'local' }, agent: 'antigravity' },
      true,
      controller.signal
    )
      .then((catalog) => {
        if (disposed || revision !== accountRevision || pendingAccount.current) {
          return
        }
        const listed = antigravityModelsFromCatalog(catalog)
        if (
          listed.length > 0 ||
          (catalog && catalog.origin !== 'unknown' && !catalog.unavailable)
        ) {
          if (accountModels.size >= 64) {
            accountModels.delete(accountModels.keys().next().value!)
          }
          accountModels.set(accountKey, listed)
          setListing({ key: accountKey, models: listed })
        }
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
  }, [modelsEnabled, modelsRevision, accountKey, switching])

  const selectAccount = useCallback(async (providerId?: string) => {
    const accountId = antigravityAccountIdFromProviderId(providerId)
    if (!accountId) {
      return
    }
    const requestRevision = ++selectRevisionRef.current
    const previousState = cachedAntigravityAccountState
    setListing(null)
    pendingAccount.current = true
    setSwitching(true)
    setModelsError(null)
    setState((current) => {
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
      pendingAccount.current = false
      setSwitching(false)
      publishAntigravityAccountState(next, { invalidateModels: true })
      setState(next)
      setError(null)
    } catch (cause: unknown) {
      if (requestRevision !== selectRevisionRef.current) {
        return
      }
      pendingAccount.current = false
      setSwitching(false)
      if (previousState) {
        setState(previousState)
      }
      setError(cause instanceof Error ? cause.message : String(cause))
      throw cause
    }
  }, [])

  const mapped = useMemo(() => {
    const built = buildAntigravityProviders(state)
    const catalogModels = (provider: CcSwitchProvider) =>
      (provider.current
        ? models
        : (accountModels.get(antigravityAccountIdFromProviderId(provider.id) ?? '') ?? [])
      ).map((entry) => ({
        id: entry.id,
        label: entry.label,
        reasoningLevels: (entry.efforts ?? []).map((effort) => effort.value)
      }))
    return {
      ...built,
      providers: built.providers.map((provider) => ({
        ...provider,
        models: catalogModels(provider)
      }))
    }
  }, [state, models])
  const modelCatalog = useMemo(
    () => ({ models, loading: switching || modelsLoading, error: modelsError, refresh }),
    [models, switching, modelsLoading, modelsError, refresh]
  )
  return {
    providers: mapped.providers,
    nativeAccount: mapped.nativeAccount,
    activeProviderId:
      mapped.providers.find((entry) => entry.current)?.id ?? mapped.providers[0]?.id,
    modelCatalog,
    switching,
    loading,
    error,
    refresh,
    selectAccount
  }
}
