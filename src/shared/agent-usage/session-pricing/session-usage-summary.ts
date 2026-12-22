import type { AgentSessionTokenUsage } from '../../agent-session/conversation-context/agent-session-context-usage'
import { isRootAgentJournalItem } from '../../agent-session/journal/agent-session-journal-producer'
import type { AgentJournalRenderItem } from '../../agent-session/journal/agent-session-journal-types'
import { readAgentJournalTurn } from '../../agent-session/lifecycle/records/agent-session-turn-record'
import {
  normalizeModelPricingKey,
  resolveModelPricing,
  type ModelTokenPricing
} from './default-model-pricing'

export type SessionModelUsageRow = {
  model: string
  normalizedModel: string
  provider: string | null
  turnsCount: number
  inputTokens: number
  cacheCreationInputTokens: number
  cacheReadInputTokens: number
  outputTokens: number
  totalTokens: number
  costUsd: number | null
  pricingSource: 'custom' | 'default' | null
  pricing: ModelTokenPricing | null
}

export type SessionUsageSummary = {
  turnCount: number
  inputTokens: number
  cacheCreationInputTokens: number
  cacheReadInputTokens: number
  outputTokens: number
  totalTokens: number
  cacheHitPercent: number | null
  latestTokensPerSecond: number | null
  averageTokensPerSecond: number | null
  totalCostUsd: number | null
  hasUnpricedModels: boolean
  allUnpriced: boolean
  models: readonly SessionModelUsageRow[]
}

const MIN_TIMED_DURATION_MS = 100

function clampTokenCount(value: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0
}

function resolveTurnDurationMs(
  durationMs: number | undefined,
  startedAt: number | undefined,
  completedAt: number | undefined
): number | null {
  if (typeof durationMs === 'number' && Number.isFinite(durationMs) && durationMs > 0) {
    return durationMs
  }
  if (
    typeof startedAt === 'number' &&
    typeof completedAt === 'number' &&
    Number.isFinite(startedAt) &&
    Number.isFinite(completedAt) &&
    completedAt > startedAt
  ) {
    return completedAt - startedAt
  }
  return null
}

function calculateCostUsd(
  tokens: {
    inputTokens: number
    cacheCreationInputTokens: number
    cacheReadInputTokens: number
    outputTokens: number
  },
  pricing: ModelTokenPricing
): number {
  const uncachedInput = tokens.inputTokens + tokens.cacheCreationInputTokens
  return (
    (uncachedInput * pricing.input +
      tokens.cacheReadInputTokens * pricing.cachedInput +
      tokens.outputTokens * pricing.output) /
    1_000_000
  )
}

type MutableModelBucket = {
  model: string
  normalizedModel: string
  provider: string | null
  turnsCount: number
  inputTokens: number
  cacheCreationInputTokens: number
  cacheReadInputTokens: number
  outputTokens: number
}

/**
 * Pure aggregator for multi-model token usage, cache hit rate, output speed (tok/s),
 * and estimated USD cost across all root turns in a session journal.
 */
export function summarizeSessionUsage(
  items: readonly AgentJournalRenderItem[],
  customPricing?: Readonly<Record<string, ModelTokenPricing>>
): SessionUsageSummary {
  const latestTurnById = new Map<
    string,
    {
      sequence: number
      tokens: AgentSessionTokenUsage
      model: string
      provider: string | null
      durationMs: number | null
    }
  >()

  for (const item of items) {
    if (!isRootAgentJournalItem(item)) {
      continue
    }
    const turn = readAgentJournalTurn(item.body)
    if (!turn) {
      continue
    }
    const tokens =
      (item.body.kind === 'turn' ? item.body.tokenUsage?.tokens : undefined) ??
      (turn.contextUsage?.used?.kind === 'estimate' ? turn.contextUsage.used.usage : undefined)
    if (!tokens) {
      continue
    }

    const existing = latestTurnById.get(turn.turnId)
    if (existing && item.sequence < existing.sequence) {
      continue
    }

    const rawModel =
      (item.body.kind === 'turn' ? item.body.tokenUsage?.model : undefined) ??
      (turn.contextUsage?.used?.kind === 'report' ? turn.contextUsage.used.model : undefined)
    const model =
      typeof rawModel === 'string' && rawModel.trim().length > 0 ? rawModel.trim() : 'unknown'
    const rawProvider = item.body.kind === 'turn' ? item.body.tokenUsage?.provider : undefined
    const provider =
      typeof rawProvider === 'string' && rawProvider.trim().length > 0 ? rawProvider.trim() : null

    latestTurnById.set(turn.turnId, {
      sequence: item.sequence,
      tokens,
      model,
      provider,
      durationMs: resolveTurnDurationMs(turn.durationMs, turn.startedAt, turn.completedAt)
    })
  }

  let turnCount = 0
  let totalInputTokens = 0
  let totalCacheCreationTokens = 0
  let totalCacheReadTokens = 0
  let totalOutputTokens = 0
  let latestSequence = -1
  let latestTokensPerSecond: number | null = null
  let timedOutputTokens = 0
  let timedDurationMs = 0

  const modelBuckets = new Map<string, MutableModelBucket>()

  for (const entry of latestTurnById.values()) {
    turnCount += 1
    const inputTokens = clampTokenCount(entry.tokens.inputTokens)
    const cacheCreationInputTokens = clampTokenCount(entry.tokens.cacheCreationInputTokens)
    const cacheReadInputTokens = clampTokenCount(entry.tokens.cacheReadInputTokens)
    const outputTokens = clampTokenCount(entry.tokens.outputTokens)

    totalInputTokens += inputTokens
    totalCacheCreationTokens += cacheCreationInputTokens
    totalCacheReadTokens += cacheReadInputTokens
    totalOutputTokens += outputTokens

    if (
      outputTokens > 0 &&
      entry.durationMs !== null &&
      entry.durationMs >= MIN_TIMED_DURATION_MS
    ) {
      const speed = outputTokens / (entry.durationMs / 1000)
      timedOutputTokens += outputTokens
      timedDurationMs += entry.durationMs
      if (entry.sequence >= latestSequence) {
        latestSequence = entry.sequence
        latestTokensPerSecond = speed
      }
    }

    const normalizedModel = normalizeModelPricingKey(entry.model) || entry.model.toLowerCase()
    const existingBucket = modelBuckets.get(normalizedModel)
    if (existingBucket) {
      existingBucket.turnsCount += 1
      existingBucket.inputTokens += inputTokens
      existingBucket.cacheCreationInputTokens += cacheCreationInputTokens
      existingBucket.cacheReadInputTokens += cacheReadInputTokens
      existingBucket.outputTokens += outputTokens
      if (!existingBucket.provider && entry.provider) {
        existingBucket.provider = entry.provider
      }
    } else {
      modelBuckets.set(normalizedModel, {
        model: entry.model,
        normalizedModel,
        provider: entry.provider,
        turnsCount: 1,
        inputTokens,
        cacheCreationInputTokens,
        cacheReadInputTokens,
        outputTokens
      })
    }
  }

  const totalContextInput = totalInputTokens + totalCacheCreationTokens + totalCacheReadTokens
  const cacheHitPercent =
    totalContextInput > 0
      ? Math.min(100, Math.round((totalCacheReadTokens / totalContextInput) * 1000) / 10)
      : null
  const averageTokensPerSecond =
    timedOutputTokens > 0 && timedDurationMs >= MIN_TIMED_DURATION_MS
      ? timedOutputTokens / (timedDurationMs / 1000)
      : null

  let knownCostSum = 0
  let hasAnyPriced = false
  let hasUnpricedModels = false

  const models: SessionModelUsageRow[] = []
  for (const bucket of modelBuckets.values()) {
    const totalTokens =
      bucket.inputTokens +
      bucket.cacheCreationInputTokens +
      bucket.cacheReadInputTokens +
      bucket.outputTokens
    const resolved =
      bucket.normalizedModel === 'unknown' ? null : resolveModelPricing(bucket.model, customPricing)
    const costUsd = resolved ? calculateCostUsd(bucket, resolved.pricing) : null
    if (costUsd !== null) {
      knownCostSum += costUsd
      hasAnyPriced = true
    } else {
      hasUnpricedModels = true
    }
    models.push({
      model: bucket.model,
      normalizedModel: bucket.normalizedModel,
      provider: bucket.provider,
      turnsCount: bucket.turnsCount,
      inputTokens: bucket.inputTokens,
      cacheCreationInputTokens: bucket.cacheCreationInputTokens,
      cacheReadInputTokens: bucket.cacheReadInputTokens,
      outputTokens: bucket.outputTokens,
      totalTokens,
      costUsd,
      pricingSource: resolved?.source ?? null,
      pricing: resolved?.pricing ?? null
    })
  }

  models.sort((left, right) => {
    if (right.totalTokens !== left.totalTokens) {
      return right.totalTokens - left.totalTokens
    }
    return left.model.localeCompare(right.model)
  })

  return {
    turnCount,
    inputTokens: totalInputTokens,
    cacheCreationInputTokens: totalCacheCreationTokens,
    cacheReadInputTokens: totalCacheReadTokens,
    outputTokens: totalOutputTokens,
    totalTokens:
      totalInputTokens + totalCacheCreationTokens + totalCacheReadTokens + totalOutputTokens,
    cacheHitPercent,
    latestTokensPerSecond,
    averageTokensPerSecond,
    totalCostUsd: hasAnyPriced ? knownCostSum : null,
    hasUnpricedModels,
    allUnpriced: models.length > 0 && !hasAnyPriced,
    models
  }
}
