import { MODEL_PRICING as CLAUDE_MODEL_PRICING } from '../claude-usage/claude-model-pricing'
import type { UsageCostDetails } from '../../shared/agent-usage/analytics/usage-cost-details'
import { antigravityRateModel } from './antigravity-model-ids'

type TokenRatesPerMillion = {
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
  longContext?: {
    thresholdTokens: number
    input: number
    output: number
    cacheRead: number
    cacheWrite: number
  }
}

const GEMINI_AND_OTHER_PRICING: Record<string, TokenRatesPerMillion> = {
  'gemini-2.5-pro': {
    input: 1.25,
    output: 10,
    cacheRead: 0.3125,
    cacheWrite: 1.25,
    longContext: {
      thresholdTokens: 200_000,
      input: 2.5,
      output: 15,
      cacheRead: 0.625,
      cacheWrite: 2.5
    }
  },
  'gemini-2.5-flash': { input: 0.3, output: 2.5, cacheRead: 0.075, cacheWrite: 0.3 },
  'gemini-2.5-flash-lite': { input: 0.1, output: 0.4, cacheRead: 0.025, cacheWrite: 0.1 },
  'gemini-3-flash-preview': { input: 0.5, output: 3, cacheRead: 0.05, cacheWrite: 0.5 },
  'gemini-3.1-pro': {
    input: 2,
    output: 12,
    cacheRead: 0.2,
    cacheWrite: 2,
    longContext: {
      thresholdTokens: 200_000,
      input: 4,
      output: 18,
      cacheRead: 0.4,
      cacheWrite: 4
    }
  },
  'gemini-3.1-flash-lite': { input: 0.25, output: 1.5, cacheRead: 0.025, cacheWrite: 0.25 },
  'gemini-3.1-flash-image': { input: 0.5, output: 3, cacheRead: 0.05, cacheWrite: 0.5 },
  'gemini-3.5-flash': { input: 0.5, output: 3, cacheRead: 0.05, cacheWrite: 0.5 },
  'gemini-3.6-flash': { input: 0.5, output: 3, cacheRead: 0.05, cacheWrite: 0.5 },
  'gemini-3.7-flash': { input: 0.5, output: 3, cacheRead: 0.05, cacheWrite: 0.5 },
  'gemini-3.8-flash': { input: 0.5, output: 3, cacheRead: 0.05, cacheWrite: 0.5 },
  'gpt-oss-120b': { input: 0.15, output: 0.6, cacheRead: 0.075, cacheWrite: 0.15 }
}

function lookupRates(model: string): TokenRatesPerMillion | null {
  const rateModel = antigravityRateModel(model.trim().toLowerCase())
  const claude = CLAUDE_MODEL_PRICING[rateModel]
  if (claude) {
    return {
      input: claude.input,
      output: claude.output,
      cacheRead: claude.cacheRead,
      cacheWrite: claude.cacheWrite,
      ...(claude.longContext
        ? {
            longContext: {
              thresholdTokens: claude.longContext.thresholdTokens,
              input: claude.longContext.input,
              output: claude.longContext.output,
              cacheRead: claude.longContext.cacheRead,
              cacheWrite: claude.longContext.cacheWrite
            }
          }
        : {})
    }
  }
  return GEMINI_AND_OTHER_PRICING[rateModel] ?? null
}

export function estimateAntigravityUsageCost(
  model: string | null,
  tokens: {
    uncachedInputTokens: number
    cachedInputTokens: number
    cacheCreationTokens: number
    outputTokens: number
  }
): { costUsd: number | null; costDetails?: UsageCostDetails } {
  if (!model) {
    return { costUsd: null }
  }
  const base = lookupRates(model)
  if (!base) {
    return { costUsd: null }
  }
  const promptTokens =
    tokens.uncachedInputTokens + tokens.cachedInputTokens + tokens.cacheCreationTokens
  const rates =
    base.longContext && promptTokens > base.longContext.thresholdTokens ? base.longContext : base
  const input = (tokens.uncachedInputTokens * rates.input) / 1_000_000
  const cacheRead = (tokens.cachedInputTokens * rates.cacheRead) / 1_000_000
  const cacheWrite = (tokens.cacheCreationTokens * rates.cacheWrite) / 1_000_000
  const output = (tokens.outputTokens * rates.output) / 1_000_000
  const cacheSavingsUsd = Math.max(
    0,
    (tokens.cachedInputTokens * (rates.input - rates.cacheRead)) / 1_000_000
  )
  const costUsd = input + cacheRead + cacheWrite + output
  return {
    costUsd,
    costDetails: {
      categoryCostUsd: { input, cacheRead, cacheWrite, output },
      cacheSavingsUsd
    }
  }
}
