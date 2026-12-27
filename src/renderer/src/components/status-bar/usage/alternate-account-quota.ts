import type {
  InactiveAccountUsage,
  ProviderRateLimits,
  RateLimitState
} from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { clampUsedPercent } from '../../../../../shared/agent-usage/display/usage-percentage-display'
import { getTightestUsageSection } from './usage-headline-sections'

export type AlternateAccountQuotaSummary = {
  availableCount: number
  bestAccountId: string
  bestRemainingPercent: number
}

export function isProviderQuotaDepleted(p: ProviderRateLimits): boolean {
  const tightest = getTightestUsageSection(p, undefined, 'all')
  return tightest !== null && clampUsedPercent(tightest.window.usedPercent) >= 100
}

function getInactiveAccountsForProvider(
  provider: ProviderRateLimits['provider'],
  rateLimits: RateLimitState
): InactiveAccountUsage[] {
  if (provider === 'codex') {
    return rateLimits.inactiveCodexAccounts
  }
  if (provider === 'claude') {
    return rateLimits.inactiveClaudeAccounts
  }
  if (provider === 'antigravity') {
    return rateLimits.inactiveAntigravityAccounts ?? []
  }
  return []
}

export function getAlternateAccountQuotaSummary(
  p: ProviderRateLimits,
  rateLimits: RateLimitState
): AlternateAccountQuotaSummary | null {
  if (!isProviderQuotaDepleted(p) || p.usageMetadata?.unverifiableOwner) {
    return null
  }
  const inactiveAccounts = getInactiveAccountsForProvider(p.provider, rateLimits)
  const available: { accountId: string; remainingPercent: number }[] = []
  for (const entry of inactiveAccounts) {
    if (!entry.rateLimits) {
      continue
    }
    const tightest = getTightestUsageSection(entry.rateLimits, undefined, 'all')
    if (!tightest) {
      continue
    }
    const remainingPercent = Math.max(0, 100 - clampUsedPercent(tightest.window.usedPercent))
    if (remainingPercent > 0) {
      available.push({ accountId: entry.accountId, remainingPercent })
    }
  }
  if (available.length === 0) {
    return null
  }
  available.sort((a, b) => b.remainingPercent - a.remainingPercent)
  return {
    availableCount: available.length,
    bestAccountId: available[0].accountId,
    bestRemainingPercent: available[0].remainingPercent
  }
}
