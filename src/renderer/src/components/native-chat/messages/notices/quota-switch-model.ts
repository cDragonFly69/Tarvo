import type { ProviderRateLimits } from '../../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { NativeChatModelBrand } from '../../session/options/controls/native-chat-model-brand'

export type QuotaSwitchTab = 'accounts' | 'models'

export type QuotaSwitchAccountItem = {
  id: string
  accountId: string | null
  provider: string
  name: string
  email?: string | null
  avatarUrl?: string | null
  isCurrent?: boolean
  /** 0-100 remaining percentage; null when usage has not been checked yet. */
  remainingPercent: number | null
  sessionRemainingPercent?: number | null
  weeklyRemainingPercent?: number | null
  exhausted: boolean
  resetsAt?: number | null
  resetText?: string | null
  onSelect: () => Promise<void> | void
}

export type QuotaSwitchModelItem = {
  id: string
  modelId: string
  label: string
  providerKey: string
  providerName: string
  brand: NativeChatModelBrand
  quotaPercent?: number | null
  quotaStatusLabel?: string | null
  isCurrent?: boolean
  disabled?: boolean
  onSelect: () => Promise<void> | void
}

export type QuotaSwitchModelGroup = {
  providerKey: string
  providerName: string
  brand: NativeChatModelBrand
  quotaPercent?: number | null
  quotaStatusLabel?: string | null
  models: readonly QuotaSwitchModelItem[]
}

export type QuotaSwitchModelChoiceInput = {
  value: string
  label: string
  providerName?: string
  brand?: NativeChatModelBrand
}

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) {
    return 0
  }
  return Math.max(0, Math.min(100, Math.round(value)))
}

export function remainingPercentFromLimits(limits: ProviderRateLimits | null | undefined): {
  remainingPercent: number | null
  sessionRemainingPercent: number | null
  weeklyRemainingPercent: number | null
  resetsAt: number | null
  exhausted: boolean
} {
  if (!limits) {
    return {
      remainingPercent: null,
      sessionRemainingPercent: null,
      weeklyRemainingPercent: null,
      resetsAt: null,
      exhausted: false
    }
  }
  const sessionRemainingPercent =
    limits.session?.usedPercent !== undefined
      ? clampPercent(100 - limits.session.usedPercent)
      : null
  const weeklyRemainingPercent =
    limits.weekly?.usedPercent !== undefined ? clampPercent(100 - limits.weekly.usedPercent) : null
  const candidates = [sessionRemainingPercent, weeklyRemainingPercent].filter(
    (value): value is number => value !== null
  )
  const remainingPercent = candidates.length > 0 ? Math.min(...candidates) : null
  const resetsAt = limits.session?.resetsAt ?? limits.weekly?.resetsAt ?? null
  const exhausted =
    (remainingPercent !== null && remainingPercent <= 0) ||
    (limits.status === 'error' && /limit|quota|exhaust|429|403/i.test(limits.error ?? ''))
  return {
    remainingPercent,
    sessionRemainingPercent,
    weeklyRemainingPercent,
    resetsAt,
    exhausted
  }
}

export function sortQuotaSwitchAccounts(
  accounts: readonly QuotaSwitchAccountItem[]
): QuotaSwitchAccountItem[] {
  return [...accounts].sort((a, b) => {
    if (a.exhausted !== b.exhausted) {
      return a.exhausted ? 1 : -1
    }
    const aScore = a.remainingPercent ?? -1
    const bScore = b.remainingPercent ?? -1
    if (aScore !== bScore) {
      return bScore - aScore
    }
    if (Boolean(a.isCurrent) !== Boolean(b.isCurrent)) {
      return a.isCurrent ? 1 : -1
    }
    return a.name.localeCompare(b.name)
  })
}

export function recommendedQuotaSwitchAccountId(
  sortedAccounts: readonly QuotaSwitchAccountItem[]
): string | null {
  const firstAvailable = sortedAccounts.find((account) => !account.exhausted)
  return firstAvailable ? firstAvailable.id : null
}

export function filterQuotaSwitchAccounts(
  accounts: readonly QuotaSwitchAccountItem[],
  query: string
): QuotaSwitchAccountItem[] {
  const trimmed = query.trim().toLowerCase()
  if (!trimmed) {
    return [...accounts]
  }
  return accounts.filter((account) =>
    [account.name, account.email ?? '', account.provider].join(' ').toLowerCase().includes(trimmed)
  )
}

export function filterAndGroupQuotaSwitchModels(
  models: readonly QuotaSwitchModelItem[],
  query: string
): QuotaSwitchModelGroup[] {
  const trimmed = query.trim().toLowerCase()
  const filtered = trimmed
    ? models.filter((model) =>
        [model.label, model.modelId, model.providerName].join(' ').toLowerCase().includes(trimmed)
      )
    : models

  const groups = new Map<string, QuotaSwitchModelGroup & { models: QuotaSwitchModelItem[] }>()
  for (const model of filtered) {
    const existing = groups.get(model.providerKey)
    if (existing) {
      existing.models.push(model)
      continue
    }
    groups.set(model.providerKey, {
      providerKey: model.providerKey,
      providerName: model.providerName,
      brand: model.brand,
      quotaPercent: model.quotaPercent,
      quotaStatusLabel: model.quotaStatusLabel,
      models: [model]
    })
  }
  return Array.from(groups.values())
}

export function nextQuotaSwitchSelectedId(args: {
  key: string
  selectableItems: readonly { id: string }[]
  effectiveSelectedId: string | null
}): string | null {
  const { key, selectableItems, effectiveSelectedId } = args
  if (selectableItems.length === 0) {
    return null
  }
  const currentIndex = selectableItems.findIndex((item) => item.id === effectiveSelectedId)
  if (key === 'ArrowDown') {
    const nextIndex = currentIndex === -1 ? 0 : (currentIndex + 1) % selectableItems.length
    return selectableItems[nextIndex].id
  }
  if (key === 'ArrowUp') {
    const prevIndex =
      currentIndex <= 0 ? selectableItems.length - 1 : (currentIndex - 1) % selectableItems.length
    return selectableItems[prevIndex].id
  }
  return null
}

export function deriveQuotaSwitchCollections(args: {
  rawAccounts: readonly QuotaSwitchAccountItem[]
  rawModels: readonly QuotaSwitchModelItem[]
  activeTab: QuotaSwitchTab
  searchQuery: string
  selectedId: string | null
}) {
  const { rawAccounts, rawModels, activeTab, searchQuery, selectedId } = args
  const sortedAccounts = sortQuotaSwitchAccounts(rawAccounts)
  const recommendedId = recommendedQuotaSwitchAccountId(sortedAccounts)
  const filteredAccounts = filterQuotaSwitchAccounts(sortedAccounts, searchQuery)
  const modelGroups = filterAndGroupQuotaSwitchModels(rawModels, searchQuery)
  const selectableItems =
    activeTab === 'accounts'
      ? filteredAccounts
          .filter((account) => !account.exhausted)
          .map((account) => ({ id: account.id, onSelect: account.onSelect }))
      : modelGroups
          .flatMap((group) => group.models)
          .filter((model) => !model.disabled)
          .map((model) => ({ id: model.id, onSelect: model.onSelect }))
  const defaultSelectedId =
    activeTab === 'accounts' &&
    recommendedId &&
    selectableItems.some((item) => item.id === recommendedId)
      ? recommendedId
      : (selectableItems[0]?.id ?? null)
  const effectiveSelectedId =
    selectedId && selectableItems.some((item) => item.id === selectedId)
      ? selectedId
      : defaultSelectedId
  return {
    recommendedId,
    filteredAccounts,
    modelGroups,
    selectableItems,
    effectiveSelectedId
  }
}
