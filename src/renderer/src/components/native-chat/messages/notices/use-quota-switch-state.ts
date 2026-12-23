import { useCallback, useMemo, useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { selectGrokQuotaSwitchAccount } from './select-grok-quota-switch-account'
import { useAppStore } from '@/store/index'
import {
  wslHostDistroForTarget,
  type AccountOwner
} from '@/runtime/provider-accounts/ownership/wsl-host-account-owner'
import { useNativeChatFailureActions } from './native-chat-failure-actions-context'
import {
  deriveQuotaSwitchCollections,
  nextQuotaSwitchSelectedId,
  type QuotaSwitchAccountItem,
  type QuotaSwitchModelItem,
  type QuotaSwitchTab
} from './quota-switch-model'
import {
  buildStoreQuotaSwitchAccounts,
  buildStoreQuotaSwitchModels,
  refreshStoreQuotaLimits,
  switchStoreProviderAccount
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
  const runtimeEnvironments = useAppStore((state) => state.runtimeEnvironments)
  const refreshClaudeRateLimitsForTarget = useAppStore(
    (state) => state.refreshClaudeRateLimitsForTarget
  )
  const refreshCodexRateLimitsForTarget = useAppStore(
    (state) => state.refreshCodexRateLimitsForTarget
  )

  const [searchQuery, setSearchQuery] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [autoRetry, setAutoRetry] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [switchError, setSwitchError] = useState<string | null>(null)

  const quotaContext = failureActions.quotaSwitch
  const retryHandler = onRetryProp ?? failureActions.retry
  const target: AccountOwner['target'] = useMemo(
    () => quotaContext?.target ?? { kind: 'local' },
    [quotaContext?.target]
  )
  const wslHostDistro = useMemo(
    () => wslHostDistroForTarget(target, runtimeEnvironments),
    [target, runtimeEnvironments]
  )

  const handleSelectCodexAccount = useCallback(
    (accountId: string | null) =>
      switchStoreProviderAccount({
        provider: 'codex',
        accountId,
        target,
        wslHostDistro,
        fetchSettings
      }),
    [target, wslHostDistro, fetchSettings]
  )

  const handleSelectClaudeAccount = useCallback(
    (accountId: string | null) =>
      switchStoreProviderAccount({
        provider: 'claude',
        accountId,
        target,
        wslHostDistro,
        fetchSettings
      }),
    [target, wslHostDistro, fetchSettings]
  )

  const handleSelectGrokAccount = useCallback(
    (accountId: string | null) =>
      selectGrokQuotaSwitchAccount({ accountId, target, fetchSettings }),
    [target, fetchSettings]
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
      onSelectGrokAccount: handleSelectGrokAccount,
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
    handleSelectGrokAccount,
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

  const { recommendedId, filteredAccounts, modelGroups, selectableItems, effectiveSelectedId } =
    useMemo(
      () =>
        deriveQuotaSwitchCollections({
          rawAccounts,
          rawModels,
          activeTab,
          searchQuery,
          selectedId
        }),
      [rawAccounts, rawModels, activeTab, searchQuery, selectedId]
    )

  const handleRefresh = useCallback(async () => {
    if (refreshing) {
      return
    }
    setRefreshing(true)
    try {
      const customRefresh = onRefreshQuotaProp ?? quotaContext?.onRefreshQuota
      await (customRefresh
        ? customRefresh()
        : refreshStoreQuotaLimits({
            wslHostDistro,
            refreshRateLimits,
            refreshClaudeRateLimitsForTarget,
            refreshCodexRateLimitsForTarget,
            fetchInactiveClaudeAccountUsage,
            fetchInactiveCodexAccountUsage
          }))
    } finally {
      setRefreshing(false)
    }
  }, [
    refreshing,
    onRefreshQuotaProp,
    quotaContext?.onRefreshQuota,
    wslHostDistro,
    refreshRateLimits,
    refreshClaudeRateLimitsForTarget,
    refreshCodexRateLimitsForTarget,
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
    openSettingsTarget({
      pane: 'accounts',
      repoId: null,
      hostScope: target,
      intent: 'native-accounts'
    })
    openSettingsPage()
    onClose()
  }, [
    onAddAccountProp,
    quotaContext?.onAddAccount,
    openSettingsTarget,
    target,
    openSettingsPage,
    onClose
  ])

  const handleConfirm = useCallback(async () => {
    if (submitting || !effectiveSelectedId) {
      return
    }
    const item = selectableItems.find((entry) => entry.id === effectiveSelectedId)
    if (!item) {
      return
    }
    setSwitchError(null)
    setSubmitting(true)
    try {
      await item.onSelect()
      if (autoRetry) {
        retryHandler?.()
      }
      onClose()
    } catch {
      setSwitchError(
        t(
          'components.native-chat.quotaSwitch.switchFailed',
          'Could not switch right now. Please try another account or model.'
        )
      )
    } finally {
      setSubmitting(false)
    }
  }, [submitting, effectiveSelectedId, selectableItems, autoRetry, retryHandler, onClose, t])

  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        onClose()
        return
      }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        const nextId = nextQuotaSwitchSelectedId({
          key: event.key,
          selectableItems,
          effectiveSelectedId
        })
        if (nextId) {
          event.preventDefault()
          setSelectedId(nextId)
        }
        return
      }
      if (event.key === 'Enter') {
        const targetEl = event.target instanceof HTMLElement ? event.target : null
        if (!targetEl?.closest('[data-no-enter-confirm="true"]') && effectiveSelectedId) {
          event.preventDefault()
          void handleConfirm()
        }
      }
    },
    [onClose, selectableItems, effectiveSelectedId, handleConfirm]
  )

  const selectItem = useCallback((id: string | null) => {
    setSwitchError(null)
    setSelectedId(id)
  }, [])

  return {
    searchQuery,
    setSearchQuery,
    setSelectedId: selectItem,
    autoRetry,
    setAutoRetry,
    refreshing,
    submitting,
    switchError,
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
