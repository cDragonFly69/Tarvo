import { getDisplayedUsagePercentage } from '../../../../../shared/agent-usage/display/usage-percentage-display'
import {
  getUsageWindowSections,
  hasUsageData
} from '../../../../../shared/agent-usage/display/usage-provider-windows'
import type { ProviderQuotaAccountEntry } from './provider-quota-ring-accounts'

export function hasSettledQuotaAccountReading(
  account: Pick<ProviderQuotaAccountEntry, 'rateLimits'>
): boolean {
  const { rateLimits } = account
  return (
    hasUsageData(rateLimits) || rateLimits.status === 'error' || rateLimits.status === 'unavailable'
  )
}

export function hasAnySettledQuotaAccount(
  accounts: readonly Pick<ProviderQuotaAccountEntry, 'rateLimits'>[]
): boolean {
  return accounts.some(hasSettledQuotaAccountReading)
}

/**
 * An account is currently available when its quota reading is present (not unavailable or
 * uncached error/unfetched) and every active window in its tracked model pool has >0% left.
 * For Antigravity, availability tracks the Gemini pool shown on the ring when Gemini buckets exist.
 */
export function isQuotaAccountAvailable(
  account: Pick<ProviderQuotaAccountEntry, 'rateLimits'>
): boolean {
  const { rateLimits } = account
  if (rateLimits.status === 'unavailable' || !hasUsageData(rateLimits)) {
    return false
  }
  const windowSections = getUsageWindowSections(rateLimits).filter(
    (section) => section.window !== null
  )
  if (windowSections.length === 0) {
    return false
  }
  if (rateLimits.provider === 'antigravity') {
    const geminiSections = windowSections.filter(
      (section) => section.kind === 'bucket' && section.name.toLowerCase().includes('gemini')
    )
    const targetSections = geminiSections.length > 0 ? geminiSections : windowSections
    return targetSections.every(
      (section) => getDisplayedUsagePercentage(section.window!.usedPercent, 'remaining') > 0
    )
  }
  return windowSections.every(
    (section) => getDisplayedUsagePercentage(section.window!.usedPercent, 'remaining') > 0
  )
}

export function countAvailableQuotaAccounts(
  accounts: readonly Pick<ProviderQuotaAccountEntry, 'rateLimits'>[]
): number {
  let available = 0
  for (const account of accounts) {
    if (isQuotaAccountAvailable(account)) {
      available += 1
    }
  }
  return available
}
