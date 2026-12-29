import type { AntigravityAccountState } from '../../../../../shared/agent-accounts/antigravity/antigravity-account-types'
import { HOST_SYSTEM_DEFAULT_USAGE_IDS } from '../../../../../shared/agent-accounts/host-system-default-usage'
import type {
  ProviderRateLimits,
  RateLimitState
} from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import { selectProviderQuotaRingPair } from './ProviderQuotaRing'
import { buildGrokAccountEntries } from './grok-provider-quota-accounts'
import {
  accountDisplayLabel,
  findMatchingManagedAccountForSystemDefault,
  placeholderQuotaReading as placeholderReading,
  type QuotaManagedAccountIdentity,
  type SystemDefaultQuotaIdentity
} from './quota-system-default-identity'
import type { SessionQuotaAccountMatch } from './use-active-session-quota-accounts'

export type { SystemDefaultQuotaIdentity }

function promoteSessionActiveAccount(
  entries: ProviderQuotaAccountEntry[],
  match: SessionQuotaAccountMatch | null | undefined
): ProviderQuotaAccountEntry[] {
  if (!match || !entries.length) {
    return entries
  }
  if (match.apiProvider) {
    const rateLimits = placeholderReading(entries[0]!.rateLimits.provider)
    return [
      { ...match.apiProvider, isActive: true, canSwitch: false, rateLimits },
      ...entries.map((entry) => ({ ...entry, isActive: false }))
    ]
  }
  const targetId = match.accountId?.trim() || null
  const targetEmail = match.email?.trim().toLowerCase() || null
  if (!targetId && !targetEmail) {
    return entries
  }
  const index = entries.findIndex((entry) =>
    targetId ? entry.id === targetId : entry.label.trim().toLowerCase() === targetEmail
  )
  if (index === -1) {
    return entries
  }
  const chosen = entries[index]!
  const rest = entries.filter((_, i) => i !== index)
  return [
    { ...chosen, isActive: true, canSwitch: false },
    ...rest.map((entry) => ({ ...entry, isActive: false, canSwitch: true }))
  ]
}

export type ProviderQuotaAccountEntry = {
  id: string
  label: string
  avatarUrl?: string | null
  planType?: string | null
  isActive: boolean
  canSwitch?: boolean
  rateLimits: ProviderRateLimits
}

type ManagedAccountIdentity = QuotaManagedAccountIdentity

function buildAntigravityAccountEntries(
  provider: ProviderRateLimits,
  rateLimits: RateLimitState | null | undefined,
  antigravityAccounts: AntigravityAccountState | null | undefined
): ProviderQuotaAccountEntry[] {
  const saved = antigravityAccounts?.accounts ?? []
  if (saved.length === 0) {
    const label = antigravityAccounts?.currentAccount?.email ?? ''
    return [
      {
        id: 'antigravity',
        label,
        avatarUrl: antigravityAccounts?.currentAccount?.avatarUrl,
        planType: antigravityAccounts?.currentAccount?.planType ?? null,
        isActive: true,
        rateLimits: provider
      }
    ]
  }

  const activeId =
    antigravityAccounts?.activeAccountId ?? antigravityAccounts?.selectedAccountId ?? saved[0]!.id
  const inactiveById = new Map(
    (rateLimits?.inactiveAntigravityAccounts ?? []).map((entry) => {
      const existing = entry.rateLimits
      const settled =
        existing !== null &&
        (existing.status === 'ok' ||
          existing.status === 'error' ||
          existing.status === 'unavailable')
      return [
        entry.accountId,
        entry.isFetching && !settled
          ? {
              ...(existing ?? placeholderReading('antigravity')),
              status: 'fetching' as const
            }
          : existing
      ]
    })
  )

  const ordered = [
    ...saved.filter((account) => account.id === activeId),
    ...saved.filter((account) => account.id !== activeId)
  ]

  return ordered.map((account) => {
    const isActive = account.id === activeId
    return {
      id: account.id,
      label: account.email?.trim() || account.id,
      avatarUrl: account.avatarUrl,
      planType: account.planType ?? null,
      isActive,
      canSwitch: !isActive,
      rateLimits: isActive
        ? provider
        : (inactiveById.get(account.id) ?? placeholderReading('antigravity'))
    }
  })
}

export function buildProviderQuotaAccountEntries(args: {
  provider: ProviderRateLimits
  rateLimits: RateLimitState | null | undefined
  settings: Pick<
    GlobalSettings,
    | 'activeCodexManagedAccountId'
    | 'codexManagedAccounts'
    | 'activeClaudeManagedAccountId'
    | 'claudeManagedAccounts'
  > | null
  antigravityAccounts?: AntigravityAccountState | null
  sessionActiveAccount?: SessionQuotaAccountMatch | null
  systemDefaultLabel: string
  systemDefaultEmail?: string | null
  systemDefaultIdentity?: SystemDefaultQuotaIdentity | null
}): ProviderQuotaAccountEntry[] {
  const {
    provider,
    rateLimits,
    settings,
    antigravityAccounts,
    sessionActiveAccount,
    systemDefaultLabel,
    systemDefaultEmail,
    systemDefaultIdentity
  } = args
  if (provider.provider === 'antigravity') {
    return promoteSessionActiveAccount(
      buildAntigravityAccountEntries(provider, rateLimits, antigravityAccounts),
      sessionActiveAccount
    )
  }
  if (provider.provider === 'grok') {
    return buildGrokAccountEntries(provider, settings, placeholderReading, systemDefaultLabel)
  }
  if (provider.provider !== 'codex' && provider.provider !== 'claude') {
    return [{ id: provider.provider, label: '', isActive: true, rateLimits: provider }]
  }

  const isCodex = provider.provider === 'codex'
  const managedAccounts: readonly ManagedAccountIdentity[] = isCodex
    ? (settings?.codexManagedAccounts ?? [])
    : (settings?.claudeManagedAccounts ?? [])
  const inactiveList = isCodex
    ? (rateLimits?.inactiveCodexAccounts ?? [])
    : (rateLimits?.inactiveClaudeAccounts ?? [])
  const activeAccountId =
    (isCodex ? settings?.activeCodexManagedAccountId : settings?.activeClaudeManagedAccountId) ??
    provider.usageMetadata?.readingAccount?.accountId ??
    null
  const accountById = new Map(managedAccounts.map((item) => [item.id, item]))
  const systemKey = HOST_SYSTEM_DEFAULT_USAGE_IDS[provider.provider]
  const resolvedSystemEmail =
    systemDefaultIdentity?.email?.trim() ||
    systemDefaultEmail?.trim() ||
    (!sessionActiveAccount?.accountId || sessionActiveAccount.accountId === systemKey
      ? sessionActiveAccount?.email?.trim()
      : null) ||
    null
  const matchedSystemManaged = findMatchingManagedAccountForSystemDefault(
    provider.provider,
    managedAccounts,
    {
      ...systemDefaultIdentity,
      email: resolvedSystemEmail
    }
  )
  const foldedActiveManaged =
    activeAccountId === null && matchedSystemManaged ? matchedSystemManaged : undefined
  const activeKey = foldedActiveManaged ? foldedActiveManaged.id : (activeAccountId ?? systemKey)
  const activeLabel = accountDisplayLabel(
    foldedActiveManaged ?? (activeAccountId ? accountById.get(activeAccountId) : undefined),
    activeKey,
    systemDefaultLabel,
    resolvedSystemEmail
  )

  const entries: ProviderQuotaAccountEntry[] = [
    {
      id: activeKey,
      label: activeLabel,
      isActive: true,
      rateLimits: provider
    }
  ]
  const seen = new Set<string>([activeKey])
  if (matchedSystemManaged) {
    seen.add(systemKey)
  }

  for (const inactive of inactiveList) {
    if (seen.has(inactive.accountId)) {
      continue
    }
    seen.add(inactive.accountId)
    entries.push({
      id: inactive.accountId,
      label: accountDisplayLabel(
        accountById.get(inactive.accountId),
        inactive.accountId,
        systemDefaultLabel,
        resolvedSystemEmail
      ),
      isActive: false,
      canSwitch: true,
      rateLimits: inactive.rateLimits ?? placeholderReading(provider.provider)
    })
  }

  for (const managed of managedAccounts) {
    if (seen.has(managed.id)) {
      continue
    }
    seen.add(managed.id)
    entries.push({
      id: managed.id,
      label: accountDisplayLabel(managed, managed.id, systemDefaultLabel),
      isActive: false,
      canSwitch: true,
      rateLimits: placeholderReading(provider.provider)
    })
  }

  return promoteSessionActiveAccount(entries, sessionActiveAccount)
}

export function buildProviderQuotaAccountMap(args: {
  providers: readonly ProviderRateLimits[]
  rateLimits: RateLimitState | null | undefined
  settings: Parameters<typeof buildProviderQuotaAccountEntries>[0]['settings']
  antigravityAccounts?: AntigravityAccountState | null
  sessionActiveAccounts?: Partial<
    Record<'antigravity' | 'codex' | 'claude', SessionQuotaAccountMatch>
  >
  systemDefaultLabel: string
  systemDefaultEmails?: Partial<Record<'codex' | 'claude', string | null>>
  systemDefaultIdentities?: Partial<Record<'codex' | 'claude', SystemDefaultQuotaIdentity | null>>
}): Partial<Record<ProviderRateLimits['provider'], ProviderQuotaAccountEntry[]>> {
  const result: Partial<Record<ProviderRateLimits['provider'], ProviderQuotaAccountEntry[]>> = {}
  for (const provider of args.providers) {
    const key = provider.provider
    result[key] = buildProviderQuotaAccountEntries({
      provider,
      rateLimits: args.rateLimits,
      settings: args.settings,
      antigravityAccounts: args.antigravityAccounts,
      sessionActiveAccount:
        key === 'antigravity' || key === 'codex' || key === 'claude'
          ? args.sessionActiveAccounts?.[key]
          : null,
      systemDefaultLabel: args.systemDefaultLabel,
      systemDefaultEmail:
        key === 'codex' || key === 'claude' ? args.systemDefaultEmails?.[key] : null,
      systemDefaultIdentity:
        key === 'codex' || key === 'claude' ? args.systemDefaultIdentities?.[key] : null
    })
  }
  return result
}

/**
 * Show the currently active account by default; if multiple accounts are actively
 * consuming quota in the current window, cycle through those in-use accounts.
 */
export function selectRingRotationAccounts(
  entries: readonly ProviderQuotaAccountEntry[]
): ProviderQuotaAccountEntry[] {
  if (entries.length <= 1) {
    return [...entries]
  }
  const active = entries.find((entry) => entry.isActive) ?? entries[0]
  const inUse = entries.filter((entry) => {
    if (entry.isActive) {
      return true
    }
    const pair = selectProviderQuotaRingPair(entry.rateLimits)
    return pair.hasReading && pair.outerUsedPercent !== null && pair.outerUsedPercent > 0
  })
  return inUse.length > 1 ? inUse : [active]
}

export {
  countAvailableQuotaAccounts,
  hasAnySettledQuotaAccount,
  hasSettledQuotaAccountReading,
  isQuotaAccountAvailable
} from './provider-quota-account-availability'
