import { MODEL_PRICING, normalizeModelForPricing } from './codex-model-pricing'
import {
  sumUsageCostDetails,
  usageCostTotal,
  type UsageCostDetails
} from '../../shared/agent-usage/analytics/usage-cost-details'

/** Long-context counts are subsets of the corresponding token totals. */
export type CodexBillableTokens = {
  inputTokens: number
  cachedInputTokens: number
  outputTokens: number
  longContextInputTokens: number
  longContextCachedInputTokens: number
  longContextOutputTokens: number
}

function priceTokens(
  rates: { input: number; cachedInput: number; output: number },
  inputTokens: number,
  cachedInputTokens: number,
  outputTokens: number
): UsageCostDetails {
  const clampedCached = Math.min(Math.max(cachedInputTokens, 0), Math.max(inputTokens, 0))
  // Cached tokens are included in input; subtract them to avoid charging both rates.
  const nonCachedInputTokens = Math.max(inputTokens - clampedCached, 0)
  return {
    categoryCostUsd: {
      input: (nonCachedInputTokens * rates.input) / 1_000_000,
      cacheRead: (clampedCached * rates.cachedInput) / 1_000_000,
      cacheWrite: 0,
      output: (Math.max(outputTokens, 0) * rates.output) / 1_000_000
    },
    cacheSavingsUsd: (clampedCached * (rates.input - rates.cachedInput)) / 1_000_000
  }
}

export function estimateCostDetails(
  model: string | null,
  tokens: CodexBillableTokens
): UsageCostDetails | undefined {
  const normalized = normalizeModelForPricing(model)
  if (!normalized) {
    return undefined
  }
  const pricing = MODEL_PRICING[normalized]
  if (!pricing.longContext) {
    return priceTokens(pricing, tokens.inputTokens, tokens.cachedInputTokens, tokens.outputTokens)
  }
  const longInput = Math.min(tokens.longContextInputTokens, tokens.inputTokens)
  const longCached = Math.min(tokens.longContextCachedInputTokens, tokens.cachedInputTokens)
  const longOutput = Math.min(tokens.longContextOutputTokens, tokens.outputTokens)
  return sumUsageCostDetails([
    priceTokens(
      pricing,
      tokens.inputTokens - longInput,
      tokens.cachedInputTokens - longCached,
      tokens.outputTokens - longOutput
    ),
    priceTokens(pricing.longContext, longInput, longCached, longOutput)
  ])
}

export function estimateCostUsd(model: string | null, tokens: CodexBillableTokens): number | null {
  return usageCostTotal(estimateCostDetails(model, tokens))
}
