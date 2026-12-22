import { useCallback, useMemo, useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store/index'
import {
  selectClaudeProviderAccount,
  selectCodexProviderAccount
} from '@/runtime/provider-accounts/observations/runtime-provider-account-selection'
import { useNativeChatFailureActions } from './native-chat-failure-actions-context'
import {
  filterAndGroupQuotaSwitchModels,
  filterQuotaSwitchAccounts,
  recommendedQuotaSwitchAccountId,
  sortQuotaSwitchAccounts,
  type QuotaSwitchAccountItem,
  type QuotaSwitchModelItem,
  type QuotaSwitchTab
} from './quota-switch-model'
import {
  buildStoreQuotaSwitchAccounts,
  buildStoreQuotaSwitchModels
} from './quota-switch-store-items'

export function useQuotaSwitchState({
  activeTab,
  onClose,
  accounts: accountsProp,
  models: modelsProp,
  onRetry: onRetryProp,
  onRefreshQuota: onRefreshQuotaProp,
  onAddAccount: onAddAccountProp
}: {
  activeTab: QuotaSwitchTab
  onClose: () => void
  accounts?: readonly QuotaSwitchAccountItem[]
  models?: readonly QuotaSwitchModelItem[]
  onRetry?: () => void
  onRefreshQuota?: () => Promise<void> | void
  onAddAccount?: () => void
}) {
  const t = useTranslate()
  const failureActions = useNativeChatFailureActions()
  const rateLimits = useAppStore((state) => state.rateLimits)
  const settings = useAppStore((state) => state.settings)
  const refreshRateLimits = useAppStore((state) => state.refreshRateLimits)
  const fetchSettings = useAppStore((state) => state.fetchSettings)
  const fetchInactiveClaudeAccountUsage = useAppStore(
    (state) => state.fetchInactiveClaudeAccountUsage
  )
  const fetchInactiveCodexAccountUsage = useAppStore(
    (state) => state.fetchInactiveCodexAccountUsage
  )
  const openSettingsPage = useAppStore((state) => state.openSettingsPage)
  const openSettingsTarget = useAppStore((state) => state.openSettingsTarget)

  const [searchQuery, setSearchQuery] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [autoRetry, setAutoRetry] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  const quotaContext = failureActions.quotaSwitch
  const retryHandler = onRetryProp ?? failureActions.retry

  const handleSelectCodexAccount = useCallback(
    async (accountId: string | null) => {
      await selectCodexProviderAccount(
        { kind: 'local' },
        { accountId, runtime: 'host', wslDistro: null }
      )
      await fetchSettings()
    },
    [fetchSettings]
  )

  const handleSelectClaudeAccount = useCallback(
    async (accountId: string | null) => {
      await selectClaudeProviderAccount(
        { kind: 'local' },
        { accountId, runtime: 'host', wslDistro: null }
      )
      await fetchSettings()
    },
    [fetchSettings]
  )

  const rawAccounts = useMemo<readonly QuotaSwitchAccountItem[]>(() => {
    if (accountsProp) {
      return accountsProp
    }
    if (quotaContext?.accounts) {
      return quotaContext.accounts
    }
    return buildStoreQuotaSwitchAccounts({
      agent: quotaContext?.agent,
      rateLimits,
      settings,
      onSelectCodexAccount: handleSelectCodexAccount,
      onSelectClaudeAccount: handleSelectClaudeAccount,
      t
    })
  }, [
    accountsProp,
    quotaContext?.accounts,
    quotaContext?.agent,
    rateLimits,
    settings,
    handleSelectCodexAccount,
    handleSelectClaudeAccount,
    t
  ])

  const rawModels = useMemo<readonly QuotaSwitchModelItem[]>(() => {
    if (modelsProp) {
      return modelsProp
    }
    if (quotaContext?.models) {
      return quotaContext.models
    }
    return buildStoreQuotaSwitchModels({
      modelChoices: quotaContext?.modelChoices,
      currentModel: quotaContext?.currentModel,
      rateLimits,
      onSelectModel: quotaContext?.onSelectModel,
      t
    })
  }, [
    modelsProp,
    quotaContext?.models,
    quotaContext?.modelChoices,
    quotaContext?.currentModel,
    quotaContext?.onSelectModel,
    rateLimits,
    t
  ])

  const sortedAccounts = useMemo(() => sortQuotaSwitchAccounts(rawAccounts), [rawAccounts])
  const recommendedId = useMemo(
    () => recommendedQuotaSwitchAccountId(sortedAccounts),
    [sortedAccounts]
  )
  const filteredAccounts = useMemo(
    () => filterQuotaSwitchAccounts(sortedAccounts, searchQuery),
    [sortedAccounts, searchQuery]
  )
  const modelGroups = useMemo(
    () => filterAndGroupQuotaSwitchModels(rawModels, searchQuery),
    [rawModels, searchQuery]
  )

  const selectableItems = useMemo(() => {
    if (activeTab === 'accounts') {
      return filteredAccounts
        .filter((account) => !account.exhausted)
        .map((account) => ({ id: account.id, onSelect: account.onSelect }))
    }
    return modelGroups
      .flatMap((group) => group.models)
      .filter((model) => !model.disabled)
      .map((model) => ({ id: model.id, onSelect: model.onSelect }))
  }, [activeTab, filteredAccounts, modelGroups])

  const defaultSelectedId = useMemo(() => {
    if (
      activeTab === 'accounts' &&
      recommendedId &&
      selectableItems.some((item) => item.id === recommendedId)
    ) {
      return recommendedId
    }
    return selectableItems[0]?.id ?? null
  }, [activeTab, recommendedId, selectableItems])

  const effectiveSelectedId = useMemo(() => {
    if (selectedId && selectableItems.some((item) => item.id === selectedId)) {
      return selectedId
    }
    return defaultSelectedId
  }, [selectedId, selectableItems, defaultSelectedId])

  const handleRefresh = useCallback(async () => {
    if (refreshing) {
      return
    }
    setRefreshing(true)
    try {
      const customRefresh = onRefreshQuotaProp ?? quotaContext?.onRefreshQuota
      await (customRefresh
        ? customRefresh()
        : Promise.all([
            refreshRateLimits(),
            fetchInactiveClaudeAccountUsage(),
            fetchInactiveCodexAccountUsage()
          ]))
    } finally {
      setRefreshing(false)
    }
  }, [
    refreshing,
    onRefreshQuotaProp,
    quotaContext?.onRefreshQuota,
    refreshRateLimits,
    fetchInactiveClaudeAccountUsage,
    fetchInactiveCodexAccountUsage
  ])

  const handleAddAccount = useCallback(() => {
    const customAdd = onAddAccountProp ?? quotaContext?.onAddAccount
    if (customAdd) {
      customAdd()
      onClose()
      return
    }
    openSettingsTarget({ pane: 'accounts', repoId: null, intent: 'native-accounts' })
    openSettingsPage()
    onClose()
  }, [onAddAccountProp, quotaContext?.onAddAccount, openSettingsTarget, openSettingsPage, onClose])

  const handleConfirm = useCallback(async () => {
    if (submitting || !effectiveSelectedId) {
      return
    }
    const target = selectableItems.find((item) => item.id === effectiveSelectedId)
    if (!target) {
      return
    }
    setSubmitting(true)
    try {
      await target.onSelect()
      if (autoRetry) {
        retryHandler?.()
      }
      onClose()
    } finally {
      setSubmitting(false)
    }
  }, [submitting, effectiveSelectedId, selectableItems, autoRetry, retryHandler, onClose])

  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        onClose()
        return
      }
      if (event.key === 'ArrowDown') {
        if (selectableItems.length === 0) {
          return
        }
        event.preventDefault()
        const currentIndex = selectableItems.findIndex((item) => item.id === effectiveSelectedId)
        const nextIndex = currentIndex === -1 ? 0 : (currentIndex + 1) % selectableItems.length
        setSelectedId(selectableItems[nextIndex].id)
        return
      }
      if (event.key === 'ArrowUp') {
        if (selectableItems.length === 0) {
          return
        }
        event.preventDefault()
        const currentIndex = selectableItems.findIndex((item) => item.id === effectiveSelectedId)
        const prevIndex =
          currentIndex <= 0
            ? selectableItems.length - 1
            : (currentIndex - 1) % selectableItems.length
        setSelectedId(selectableItems[prevIndex].id)
        return
      }
      if (event.key === 'Enter') {
        const targetEl = event.target instanceof HTMLElement ? event.target : null
        if (targetEl?.closest('[data-no-enter-confirm="true"]')) {
          return
        }
        if (effectiveSelectedId) {
          event.preventDefault()
          void handleConfirm()
        }
      }
    },
    [onClose, selectableItems, effectiveSelectedId, handleConfirm]
  )

  return {
    searchQuery,
    setSearchQuery,
    setSelectedId,
    autoRetry,
    setAutoRetry,
    refreshing,
    submitting,
    recommendedId,
    filteredAccounts,
    modelGroups,
    effectiveSelectedId,
    handleRefresh,
    handleAddAccount,
    handleConfirm,
    handleKeyDown
  }
}
