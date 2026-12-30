import { totalUsageTokens } from '../../agent-session/conversation-context/agent-session-turn-usage'
import { isRootAgentJournalItem } from '../../agent-session/journal/agent-session-journal-producer'
import type {
  AgentJournalRenderItem,
  AgentJournalTurnLifecycle
} from '../../agent-session/journal/agent-session-journal-types'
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
  latestRequestTokens: number | null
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
    { sequence: number; revision: number; turn: AgentJournalTurnLifecycle }
  >()
  for (const item of items) {
    if (!isRootAgentJournalItem(item)) {
      continue
    }
    const turn = readAgentJournalTurn(item.body)
    if (!turn) {
      continue
    }
    const existing = latestTurnById.get(turn.turnId)
    if (
      !existing ||
      item.sequence > existing.sequence ||
      (item.sequence === existing.sequence && item.revision > existing.revision)
    ) {
      latestTurnById.set(turn.turnId, { sequence: item.sequence, revision: item.revision, turn })
    }
  }

  let turnCount = 0
  let totalInputTokens = 0
  let totalCacheCreationTokens = 0
  let totalCacheReadTokens = 0
  let totalOutputTokens = 0
  let latestSequence = -1
  let latestRequestTokens: number | null = null
  let latestTokensPerSecond: number | null = null
  let timedOutputTokens = 0
  let timedDurationMs = 0

  const modelBuckets = new Map<string, MutableModelBucket>()

  for (const item of latestTurnById.values()) {
    const { turn } = item
    if (turn.state === 'running') {
      continue
    }
    const usage = turn.tokenUsage
    if (item.sequence >= latestSequence) {
      latestSequence = item.sequence
      latestTokensPerSecond = null
      latestRequestTokens = usage?.scope === 'last-request' ? totalUsageTokens(usage.tokens) : null
    }
    // A context snapshot or one resumed request cannot stand in for a whole turn.
    if (usage?.scope !== 'turn') {
      continue
    }
    const model = usage.model?.trim() || 'unknown'
    const provider = usage.provider?.trim() || null
    const durationMs = resolveTurnDurationMs(turn.durationMs, turn.startedAt, turn.completedAt)
    turnCount += 1
    const inputTokens = clampTokenCount(usage.tokens.inputTokens)
    const cacheCreationInputTokens = clampTokenCount(usage.tokens.cacheCreationInputTokens)
    const cacheReadInputTokens = clampTokenCount(usage.tokens.cacheReadInputTokens)
    const outputTokens = clampTokenCount(usage.tokens.outputTokens)

    totalInputTokens += inputTokens
    totalCacheCreationTokens += cacheCreationInputTokens
    totalCacheReadTokens += cacheReadInputTokens
    totalOutputTokens += outputTokens

    if (outputTokens > 0 && durationMs !== null && durationMs >= MIN_TIMED_DURATION_MS) {
      const speed = outputTokens / (durationMs / 1000)
      timedOutputTokens += outputTokens
      timedDurationMs += durationMs
      if (item.sequence === latestSequence) {
        latestTokensPerSecond = speed
      }
    }

    const normalizedModel = normalizeModelPricingKey(model) || model.toLowerCase()
    const existingBucket = modelBuckets.get(normalizedModel)
    if (existingBucket) {
      existingBucket.turnsCount += 1
      existingBucket.inputTokens += inputTokens
      existingBucket.cacheCreationInputTokens += cacheCreationInputTokens
      existingBucket.cacheReadInputTokens += cacheReadInputTokens
      existingBucket.outputTokens += outputTokens
      if (!existingBucket.provider && provider) {
        existingBucket.provider = provider
      }
    } else {
      modelBuckets.set(normalizedModel, {
        model,
        normalizedModel,
        provider,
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
    latestRequestTokens,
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
