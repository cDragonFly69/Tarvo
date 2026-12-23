import { getManagedAccountDisplayName } from '../../../../../shared/agent-accounts/managed-account-display-names'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import type { ProviderQuotaAccountEntry } from './provider-quota-ring-accounts'

type GrokSettings = {
  grokManagedAccounts?: GlobalSettings['grokManagedAccounts']
  activeGrokManagedAccountId?: GlobalSettings['activeGrokManagedAccountId']
  managedAccountDisplayNames?: GlobalSettings['managedAccountDisplayNames']
  activeCodexManagedAccountId?: GlobalSettings['activeCodexManagedAccountId']
} | null

/** Sidebar account list for Grok: the host login stays switchable beside every saved account. */
export function buildGrokAccountEntries(
  provider: ProviderRateLimits,
  settings: GrokSettings,
  placeholderReading: (provider: ProviderRateLimits['provider']) => ProviderRateLimits,
  systemDefaultLabel = 'System Default'
): ProviderQuotaAccountEntry[] {
  const managed = settings?.grokManagedAccounts ?? []
  const activeId = settings?.activeGrokManagedAccountId ?? null
  const systemActive = activeId === null
  const entries: ProviderQuotaAccountEntry[] = [
    {
      id: 'grok:system-default',
      label: systemDefaultLabel,
      isActive: systemActive,
      canSwitch: !systemActive,
      rateLimits: systemActive ? provider : placeholderReading('grok')
    }
  ]
  for (const account of managed) {
    const isActive = account.id === activeId
    entries.push({
      id: account.id,
      label:
        getManagedAccountDisplayName(settings?.managedAccountDisplayNames, 'grok', account.id) ||
        account.email,
      isActive,
      canSwitch: !isActive,
      rateLimits: isActive ? provider : placeholderReading('grok')
    })
  }
  return entries
}
