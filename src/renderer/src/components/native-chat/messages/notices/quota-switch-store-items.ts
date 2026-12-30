import type {
  ProviderRateLimits,
  RateLimitState
} from '../../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { formatUsageLimitResetShort } from '../../../../../../shared/agent-session/failures/agent-session-usage-limit'
import { getManagedAccountDisplayName } from '../../../../../../shared/agent-accounts/managed-account-display-names'
import { HOST_SYSTEM_DEFAULT_USAGE_IDS } from '../../../../../../shared/agent-accounts/host-system-default-usage'
import { syncActiveSessionProviderAccountSwitch } from '@/lib/provider-accounts/active-session-provider-account-sync'
import type { AppState } from '@/store/types'
import {
  emptyClaudeAccountsState,
  emptyCodexAccountsState
} from '@/runtime/provider-accounts/observations/runtime-provider-accounts-client'
import {
  selectClaudeProviderAccount,
  selectCodexProviderAccount
} from '@/runtime/provider-accounts/observations/runtime-provider-account-selection'
import type { AccountOwner } from '@/runtime/provider-accounts/ownership/wsl-host-account-owner'
import type { RateLimitRuntimeTarget } from '../../../../../../shared/agent-usage/rate-limits/rate-limit-types'

export async function refreshStoreQuotaLimits(args: {
  wslHostDistro: string | null
  refreshRateLimits: () => Promise<void>
  refreshClaudeRateLimitsForTarget: (target: RateLimitRuntimeTarget) => Promise<void>
  refreshCodexRateLimitsForTarget: (target: RateLimitRuntimeTarget) => Promise<void>
  fetchInactiveClaudeAccountUsage: () => Promise<void>
  fetchInactiveCodexAccountUsage: () => Promise<void>
}): Promise<void> {
  const {
    wslHostDistro,
    refreshRateLimits,
    refreshClaudeRateLimitsForTarget,
    refreshCodexRateLimitsForTarget,
    fetchInactiveClaudeAccountUsage,
    fetchInactiveCodexAccountUsage
  } = args
  await Promise.all([
    refreshRateLimits(),
    ...(wslHostDistro
      ? [
          refreshClaudeRateLimitsForTarget({ runtime: 'wsl', wslDistro: wslHostDistro }),
          refreshCodexRateLimitsForTarget({ runtime: 'wsl', wslDistro: wslHostDistro })
        ]
      : []),
    fetchInactiveClaudeAccountUsage(),
    fetchInactiveCodexAccountUsage()
  ])
}
import { resolveClaudeStatusAccountState } from '@/components/status-bar/accounts/status-bar-claude-accounts'
import { resolveCodexStatusAccountState } from '@/components/status-bar/accounts/status-bar-codex-accounts'
import type { Translate } from '@/i18n/use-translate'
import {
  modelBrandName,
  nativeChatModelBrand,
  type NativeChatModelBrand
} from '../../session/options/controls/native-chat-model-brand'
import {
  remainingPercentFromLimits,
  type QuotaSwitchAccountItem,
  type QuotaSwitchModelChoiceInput,
  type QuotaSwitchModelItem
} from './quota-switch-model'

export function formatAccountResetLabel(
  account: Pick<QuotaSwitchAccountItem, 'resetsAt' | 'resetText'>,
  t: Translate
): string | null {
  if (account.resetText) {
    return account.resetText
  }
  if (!account.resetsAt || !Number.isFinite(account.resetsAt)) {
    return null
  }
  const formatted = formatUsageLimitResetShort(account.resetsAt)
  return t('components.native-chat.quotaSwitch.resetsAt', 'Resets {{time}}', { time: formatted })
}

export function quotaBarToneClass(remainingPercent: number | null, exhausted: boolean): string {
  if (exhausted || (remainingPercent !== null && remainingPercent < 20)) {
    return 'bg-destructive'
  }
  if (remainingPercent !== null && remainingPercent < 50) {
    return 'bg-amber-500'
  }
  return 'bg-emerald-500'
}

export async function switchStoreProviderAccount(args: {
  provider: 'codex' | 'claude'
  accountId: string | null
  target: AccountOwner['target']
  wslHostDistro: string | null
  fetchSettings: () => Promise<void>
}): Promise<void> {
  const { provider, accountId, target, wslHostDistro, fetchSettings } = args
  const payload = {
    accountId,
    runtime: (wslHostDistro ? 'wsl' : 'host') as 'wsl' | 'host',
    wslDistro: wslHostDistro
  }
  await (provider === 'codex'
    ? selectCodexProviderAccount(target, payload)
    : selectClaudeProviderAccount(target, payload))
  if (target.kind === 'local') {
    await fetchSettings()
  }
  await syncActiveSessionProviderAccountSwitch({
    provider,
    accountId: accountId ?? HOST_SYSTEM_DEFAULT_USAGE_IDS[provider],
    host: target
  })
}

export function buildStoreQuotaSwitchAccounts(args: {
  agent?: string
  rateLimits: RateLimitState | null | undefined
  settings: AppState['settings'] | null | undefined
  onSelectCodexAccount?: (accountId: string | null) => Promise<void> | void
  onSelectClaudeAccount?: (accountId: string | null) => Promise<void> | void
  onSelectGrokAccount?: (accountId: string | null) => Promise<void> | void
  t: Translate
}): QuotaSwitchAccountItem[] {
  const {
    agent,
    rateLimits,
    settings,
    onSelectCodexAccount,
    onSelectClaudeAccount,
    onSelectGrokAccount,
    t
  } = args
  const items: QuotaSwitchAccountItem[] = []
  const codexSettings = settings?.codexManagedAccounts
    ? resolveCodexStatusAccountState(settings, emptyCodexAccountsState(), null)
    : null
  if ((agent === 'codex' || !agent) && codexSettings && codexSettings.accounts.length > 0) {
    const activeId =
      codexSettings.activeAccountIdsByRuntime?.host ?? codexSettings.activeAccountId ?? null
    for (const account of codexSettings.accounts) {
      const isCurrent = account.id === activeId
      const limits = isCurrent
        ? rateLimits?.codex
        : rateLimits?.inactiveCodexAccounts?.find((entry) => entry.accountId === account.id)
            ?.rateLimits
      const stats = remainingPercentFromLimits(limits)
      items.push({
        id: `codex:${account.id}`,
        accountId: account.id,
        provider: 'Codex',
        name: account.displayName || account.email || account.id,
        email: account.email ?? null,
        isCurrent,
        ...stats,
        onSelect: () => onSelectCodexAccount?.(account.id)
      })
    }
  }
  const claudeSettings = settings?.claudeManagedAccounts
    ? resolveClaudeStatusAccountState(settings, emptyClaudeAccountsState(), null)
    : null
  if ((agent === 'claude' || !agent) && claudeSettings && claudeSettings.accounts.length > 0) {
    const activeId =
      claudeSettings.activeAccountIdsByRuntime?.host ?? claudeSettings.activeAccountId ?? null
    for (const account of claudeSettings.accounts) {
      const isCurrent = account.id === activeId
      const limits = isCurrent
        ? rateLimits?.claude
        : rateLimits?.inactiveClaudeAccounts?.find((entry) => entry.accountId === account.id)
            ?.rateLimits
      const stats = remainingPercentFromLimits(limits)
      items.push({
        id: `claude:${account.id}`,
        accountId: account.id,
        provider: 'Claude',
        name: account.displayName || account.email || account.id,
        email: account.email ?? null,
        isCurrent,
        ...stats,
        onSelect: () => onSelectClaudeAccount?.(account.id)
      })
    }
  }
  const grokAccounts = settings?.grokManagedAccounts ?? []
  if ((agent === 'grok' || !agent) && grokAccounts.length > 0) {
    const activeGrokId = settings?.activeGrokManagedAccountId ?? null
    const grokStats = remainingPercentFromLimits(rateLimits?.grok)
    const systemCurrent = activeGrokId === null
    items.push({
      id: 'grok:system-default',
      accountId: null,
      provider: 'Grok',
      name: t('components.native-chat.quotaSwitch.systemDefault', 'System Default'),
      isCurrent: systemCurrent,
      ...(systemCurrent ? grokStats : remainingPercentFromLimits(null)),
      onSelect: () => onSelectGrokAccount?.(null)
    })
    for (const account of grokAccounts) {
      const isCurrent = account.id === activeGrokId
      const displayName = getManagedAccountDisplayName(
        settings?.managedAccountDisplayNames,
        'grok',
        account.id
      )
      items.push({
        id: `grok:${account.id}`,
        accountId: account.id,
        provider: 'Grok',
        name: displayName || account.email || account.id,
        email: account.email ?? null,
        isCurrent,
        ...(isCurrent ? grokStats : remainingPercentFromLimits(null)),
        onSelect: () => onSelectGrokAccount?.(account.id)
      })
    }
  }
  if ((agent === 'antigravity' || !agent) && rateLimits?.antigravity) {
    const stats = remainingPercentFromLimits(rateLimits.antigravity)
    items.push({
      id: 'antigravity:active',
      accountId: null,
      provider: 'Antigravity',
      name: t('components.native-chat.quotaSwitch.antigravityAccount', 'Antigravity Account'),
      isCurrent: true,
      ...stats,
      onSelect: () => {}
    })
  }
  return items
}

function limitsForModelBrand(
  brand: NativeChatModelBrand,
  rateLimits: RateLimitState | null | undefined
): ProviderRateLimits | null | undefined {
  if (!rateLimits) {
    return null
  }
  switch (brand) {
    case 'openai':
      return rateLimits.codex
    case 'anthropic':
      return rateLimits.claude
    case 'google':
      return rateLimits.antigravity
    case 'kimi':
      return rateLimits.kimi
    case 'minimax':
      return rateLimits.minimax
    case 'xai':
      return rateLimits.grok
    case 'zhipu':
      return rateLimits.zcode
    default:
      return null
  }
}

export function buildStoreQuotaSwitchModels(args: {
  modelChoices?: readonly QuotaSwitchModelChoiceInput[]
  currentModel?: string
  rateLimits: RateLimitState | null | undefined
  onSelectModel?: (modelId: string) => Promise<void> | void
  t: Translate
}): QuotaSwitchModelItem[] {
  const { modelChoices = [], currentModel, rateLimits, onSelectModel, t } = args
  return modelChoices.map((choice) => {
    const brand = choice.brand ?? nativeChatModelBrand(choice.value, choice.label)
    const providerName = choice.providerName ?? modelBrandName(brand, t)
    const limits = limitsForModelBrand(brand, rateLimits)
    const stats = remainingPercentFromLimits(limits)
    const quotaStatusLabel = stats.exhausted
      ? t('components.native-chat.quotaSwitch.exhausted', 'Exhausted')
      : stats.remainingPercent !== null
        ? `${stats.remainingPercent}%`
        : t('components.native-chat.quotaSwitch.available', 'Available')
    return {
      id: `${brand}:${choice.value}`,
      modelId: choice.value,
      label: choice.label,
      providerKey: brand,
      providerName,
      brand,
      quotaPercent: stats.remainingPercent,
      quotaStatusLabel,
      isCurrent: currentModel === choice.value,
      disabled: Boolean(stats.exhausted),
      onSelect: () => onSelectModel?.(choice.value)
    }
  })
}
