import type {
  ExtraUsageBalance,
  ProviderRateLimits,
  RateLimitWindow
} from '../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { GrokAuthSession } from './grok-auth'

const MONTHLY_WINDOW_MINUTES = 43_200

export type GrokMoneyVal = { val?: string | number }

export type GrokExtraUsageConfig = {
  currentPeriod?: { end?: string }
  billingPeriodEnd?: string
  monthlyLimit?: GrokMoneyVal
  used?: GrokMoneyVal
  onDemandCap?: GrokMoneyVal
  onDemandUsed?: GrokMoneyVal
  prepaidBalance?: GrokMoneyVal
}

export function parseMoneyVal(value: GrokMoneyVal | undefined): number | null {
  const raw = value?.val
  const num = typeof raw === 'string' ? Number.parseFloat(raw) : raw
  return typeof num === 'number' && Number.isFinite(num) ? num : null
}

export function parseGrokResetDescription(isoString: string | undefined): string | null {
  if (!isoString) {
    return null
  }
  const date = new Date(isoString)
  if (Number.isNaN(date.getTime())) {
    return null
  }
  const isToday = date.toDateString() === new Date().toDateString()
  return isToday
    ? date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
    : date.toLocaleDateString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' })
}

export function mapGrokMonthlyUsage(config: GrokExtraUsageConfig): RateLimitWindow | null {
  const limit = parseMoneyVal(config.monthlyLimit)
  const used = parseMoneyVal(config.used)
  if (limit === null || used === null || limit <= 0) {
    return null
  }
  const usedPercent = Math.min(100, Math.max(0, (used / limit) * 100))
  const periodEnd = config.currentPeriod?.end ?? config.billingPeriodEnd
  const resetsAt = periodEnd ? Date.parse(periodEnd) : null
  return {
    usedPercent,
    windowMinutes: MONTHLY_WINDOW_MINUTES,
    resetsAt: resetsAt !== null && Number.isFinite(resetsAt) ? resetsAt : null,
    resetDescription: parseGrokResetDescription(periodEnd)
  }
}

export function mapGrokExtraUsage(config: GrokExtraUsageConfig): ExtraUsageBalance | null {
  const balance = parseMoneyVal(config.prepaidBalance)
  const spent = parseMoneyVal(config.onDemandUsed) ?? parseMoneyVal(config.used)
  const spendLimit = parseMoneyVal(config.onDemandCap) ?? parseMoneyVal(config.monthlyLimit)
  if (balance === null && spent === null && spendLimit === null) {
    return null
  }
  const periodEnd = config.currentPeriod?.end ?? config.billingPeriodEnd
  const resetsAt = periodEnd ? Date.parse(periodEnd) : null
  const spentPercent =
    spent !== null && spendLimit !== null && spendLimit > 0
      ? Math.min(100, Math.max(0, (spent / spendLimit) * 100))
      : null
  return {
    unit: 'currency',
    enabled: balance === null || balance > 0,
    disabledReason: balance !== null && balance <= 0 ? 'Grok balance exhausted' : null,
    resetsAt: resetsAt !== null && Number.isFinite(resetsAt) ? resetsAt : null,
    balance,
    currencyCode: 'USD',
    spent,
    spendLimit,
    spentPercent
  }
}

export function parseGrokRetryAfterMs(headers: {
  get: (name: string) => string | null
}): number | null {
  const retryAfter = headers.get('retry-after')?.trim()
  if (retryAfter) {
    const seconds = Number(retryAfter)
    if (Number.isFinite(seconds) && seconds > 0) {
      return Date.now() + Math.round(seconds * 1000)
    }
    const parsedDate = Date.parse(retryAfter)
    if (Number.isFinite(parsedDate) && parsedDate > Date.now()) {
      return parsedDate
    }
  }
  const resetHeader = headers.get('x-ratelimit-reset')?.trim()
  if (resetHeader) {
    const num = Number(resetHeader)
    if (Number.isFinite(num) && num > 0) {
      const ms =
        num > 1_000_000_000_000 ? num : num > 1_000_000_000 ? num * 1000 : Date.now() + num * 1000
      if (ms > Date.now()) {
        return ms
      }
    }
  }
  return null
}

export function buildGrokBalanceExhaustedResult(
  session: GrokAuthSession,
  weeklyWindowMinutes: number
): ProviderRateLimits {
  const authLabel = session.email?.trim() || session.userId || 'Grok account'
  return {
    provider: 'grok',
    session: null,
    weekly: {
      usedPercent: 100,
      windowMinutes: weeklyWindowMinutes,
      resetsAt: null,
      resetDescription: null
    },
    extraUsage: {
      unit: 'currency',
      enabled: false,
      disabledReason: 'Grok balance exhausted',
      resetsAt: null,
      balance: 0,
      currencyCode: 'USD',
      spent: null,
      spendLimit: null,
      spentPercent: 100
    },
    updatedAt: Date.now(),
    error: null,
    status: 'ok',
    usageMetadata: {
      source: 'oauth',
      authProvenance: authLabel
    }
  }
}
