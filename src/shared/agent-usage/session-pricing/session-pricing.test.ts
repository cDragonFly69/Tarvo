import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { AgentJournalRenderItem } from '../../agent-session/journal/agent-session-journal-types'
import {
  normalizeModelPricingKey,
  resolveModelPricing,
  type ModelTokenPricing
} from './default-model-pricing'
import {
  CUSTOM_MODEL_PRICING_STORAGE_KEY,
  readCustomModelPricing,
  removeCustomModelPricing,
  resetCustomModelPricing,
  sanitizeModelTokenPricing,
  subscribeCustomModelPricing,
  upsertCustomModelPricing
} from './custom-model-pricing-storage'
import { summarizeSessionUsage } from './session-usage-summary'

function makeTurnItem(params: {
  turnId: string
  sequence: number
  model?: string
  provider?: string
  inputTokens: number
  cacheCreationInputTokens?: number
  cacheReadInputTokens?: number
  outputTokens: number
  durationMs?: number
  startedAt?: number
  completedAt?: number
  subagent?: boolean
  scope?: 'turn' | 'last-request'
}): AgentJournalRenderItem {
  return {
    itemId: `item-${params.turnId}`,
    sequence: params.sequence,
    revision: 1,
    observedAt: params.sequence * 1000,
    ...(params.subagent ? { agentId: 'sub-1' } : {}),
    body: {
      kind: 'turn',
      turnId: params.turnId,
      state: 'completed',
      ...(params.durationMs !== undefined ? { durationMs: params.durationMs } : {}),
      ...(params.startedAt !== undefined ? { startedAt: params.startedAt } : {}),
      ...(params.completedAt !== undefined ? { completedAt: params.completedAt } : {}),
      tokenUsage: {
        scope: params.scope ?? 'turn',
        ...(params.model ? { model: params.model } : {}),
        ...(params.provider ? { provider: params.provider } : {}),
        tokens: {
          inputTokens: params.inputTokens,
          cacheCreationInputTokens: params.cacheCreationInputTokens ?? 0,
          cacheReadInputTokens: params.cacheReadInputTokens ?? 0,
          outputTokens: params.outputTokens
        }
      }
    }
  }
}

describe('default-model-pricing', () => {
  it('matches exact and normalized family/prefix variants across providers', () => {
    expect(normalizeModelPricingKey('anthropic/claude-sonnet-4-5 (high)')).toBe('claude-sonnet-4-5')

    const claudeDated = resolveModelPricing('claude-sonnet-4-5-20250929')
    expect(claudeDated?.source).toBe('default')
    expect(claudeDated?.matchedKey).toBe('claude-sonnet-4-5')
    expect(claudeDated?.pricing).toEqual({ input: 3, cachedInput: 0.3, output: 15 })

    const codexTier = resolveModelPricing('openai/gpt-5.3-codex-high')
    expect(codexTier?.matchedKey).toBe('gpt-5.3-codex')
    expect(codexTier?.pricing.output).toBe(14)

    const gemini = resolveModelPricing('google/gemini-2.5-pro-preview-05-06')
    expect(gemini?.matchedKey).toBe('gemini-2.5-pro')

    const deepseek = resolveModelPricing('deepseek/deepseek-reasoner:thinking')
    expect(deepseek?.matchedKey).toBe('deepseek-reasoner')
    expect(deepseek?.pricing).toEqual({ input: 0.55, cachedInput: 0.14, output: 2.19 })
  })

  it('returns null gracefully for unknown models without throwing or NaN', () => {
    expect(resolveModelPricing('my-private-finetune-v9')).toBeNull()
    expect(resolveModelPricing('')).toBeNull()
    expect(resolveModelPricing(null)).toBeNull()
  })

  it('prefers custom pricing overrides over built-in defaults', () => {
    const custom: Record<string, ModelTokenPricing> = {
      'claude-sonnet-4-5': { input: 1.5, cachedInput: 0.15, output: 7.5 },
      'custom-local-70b': { input: 0, cachedInput: 0, output: 0 }
    }
    const overridden = resolveModelPricing('claude-sonnet-4-5-20250929', custom)
    expect(overridden?.source).toBe('custom')
    expect(overridden?.pricing).toEqual({ input: 1.5, cachedInput: 0.15, output: 7.5 })

    const customOnly = resolveModelPricing('custom-local-70b', custom)
    expect(customOnly?.source).toBe('custom')
    expect(customOnly?.pricing).toEqual({ input: 0, cachedInput: 0, output: 0 })
  })
})

describe('custom-model-pricing-storage', () => {
  const originalLocalStorage = globalThis.localStorage

  beforeEach(() => {
    resetCustomModelPricing()
  })

  afterEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      writable: true,
      value: originalLocalStorage
    })
    resetCustomModelPricing()
  })

  it('validates non-negative finite numbers and rejects invalid values', () => {
    expect(sanitizeModelTokenPricing({ input: 1, cachedInput: 0.1, output: 5 })).toEqual({
      input: 1,
      cachedInput: 0.1,
      output: 5
    })
    expect(sanitizeModelTokenPricing({ input: -1, cachedInput: 0, output: 1 })).toBeNull()
    expect(sanitizeModelTokenPricing({ input: Number.NaN, cachedInput: 0, output: 1 })).toBeNull()
    expect(
      sanitizeModelTokenPricing({ input: 1, cachedInput: Number.POSITIVE_INFINITY, output: 1 })
    ).toBeNull()
    expect(() =>
      upsertCustomModelPricing('bad-model', { input: -0.5, cachedInput: 0, output: 1 })
    ).toThrow()
  })

  it('works safely without localStorage and notifies subscribers on upsert/remove/reset', () => {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      writable: true,
      value: undefined
    })

    let notifications = 0
    const unsubscribe = subscribeCustomModelPricing(() => {
      notifications += 1
    })

    const snap1 = readCustomModelPricing()
    expect(snap1).toEqual({})

    const snap2 = upsertCustomModelPricing('DeepSeek/DeepSeek-V3', {
      input: 0.2,
      cachedInput: 0.05,
      output: 0.8
    })
    expect(snap2['deepseek-v3']).toEqual({ input: 0.2, cachedInput: 0.05, output: 0.8 })
    expect(readCustomModelPricing()).toBe(snap2)
    expect(notifications).toBe(1)

    const snap3 = removeCustomModelPricing('deepseek-v3')
    expect(snap3).toEqual({})
    expect(notifications).toBe(2)

    upsertCustomModelPricing('my-model', { input: 1, cachedInput: 0.2, output: 3 })
    const snap4 = resetCustomModelPricing()
    expect(snap4).toEqual({})
    expect(notifications).toBe(4)

    unsubscribe()
  })

  it('persists to and restores from localStorage when available', () => {
    const store = new Map<string, string>()
    const mockStorage: Storage = {
      get length() {
        return store.size
      },
      clear: () => store.clear(),
      getItem: (key: string) => store.get(key) ?? null,
      key: (index: number) => Array.from(store.keys())[index] ?? null,
      removeItem: (key: string) => {
        store.delete(key)
      },
      setItem: (key: string, value: string) => {
        store.set(key, value)
      }
    }
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      writable: true,
      value: mockStorage
    })

    upsertCustomModelPricing('my-custom-model', { input: 2, cachedInput: 0.5, output: 6 })
    const raw = store.get(CUSTOM_MODEL_PRICING_STORAGE_KEY)
    expect(raw).toContain('my-custom-model')

    // Calling readCustomModelPricing twice without changes returns the exact same snapshot reference.
    const a = readCustomModelPricing()
    const b = readCustomModelPricing()
    expect(a).toBe(b)
    expect(a['my-custom-model']).toEqual({ input: 2, cachedInput: 0.5, output: 6 })
  })
})

describe('summarizeSessionUsage', () => {
  it('aggregates multi-model tokens, cache hit rate, tok/s, and USD cost while ignoring subagents', () => {
    const items: AgentJournalRenderItem[] = [
      makeTurnItem({
        turnId: 't1',
        sequence: 1,
        model: 'claude-sonnet-4-5-20250929',
        provider: 'claude',
        inputTokens: 100_000,
        cacheCreationInputTokens: 0,
        cacheReadInputTokens: 900_000,
        outputTokens: 10_000,
        durationMs: 10_000
      }),
      makeTurnItem({
        turnId: 't2',
        sequence: 2,
        model: 'gpt-5.3-codex',
        provider: 'codex',
        inputTokens: 200_000,
        cacheReadInputTokens: 800_000,
        outputTokens: 20_000,
        startedAt: 1_000,
        completedAt: 21_000
      }),
      // Subagent turn must not double-count into root session summary.
      makeTurnItem({
        turnId: 'sub-t1',
        sequence: 3,
        model: 'claude-haiku-4-5',
        inputTokens: 50_000,
        outputTokens: 5_000,
        subagent: true
      })
    ]

    const summary = summarizeSessionUsage(items)
    expect(summary.turnCount).toBe(2)
    expect(summary.inputTokens).toBe(300_000)
    expect(summary.cacheReadInputTokens).toBe(1_700_000)
    expect(summary.outputTokens).toBe(30_000)
    expect(summary.totalTokens).toBe(2_030_000)
    // 1.7M / 2.0M = 85%
    expect(summary.cacheHitPercent).toBe(85)
    // Latest turn t2: 20_000 / 20s = 1000 tok/s; average: 30_000 / 30s = 1000 tok/s
    expect(summary.latestTokensPerSecond).toBe(1000)
    expect(summary.averageTokensPerSecond).toBe(1000)

    expect(summary.models).toHaveLength(2)
    // claude-sonnet-4-5: 100k*3 + 900k*0.3 + 10k*15 = 0.3 + 0.27 + 0.15 = 0.72
    // gpt-5.3-codex: 200k*1.75 + 800k*0.175 + 20k*14 = 0.35 + 0.14 + 0.28 = 0.77
    expect(summary.totalCostUsd).toBeCloseTo(1.49, 6)
    expect(summary.allUnpriced).toBe(false)
    expect(summary.hasUnpricedModels).toBe(false)
  })

  it('counts a revised turn once and keeps a resumed request out of totals and speed', () => {
    const first = makeTurnItem({
      turnId: 't1',
      sequence: 1,
      inputTokens: 100,
      outputTokens: 50,
      durationMs: 500
    })
    const revision = makeTurnItem({
      turnId: 't1',
      sequence: 1,
      inputTokens: 100,
      outputTokens: 100,
      durationMs: 500
    })
    const request = makeTurnItem({
      turnId: 't2',
      sequence: 2,
      scope: 'last-request',
      inputTokens: 200,
      outputTokens: 50,
      durationMs: 500
    })
    const summary = summarizeSessionUsage([{ ...revision, revision: 2 }, first, request])
    expect(summary).toMatchObject({
      turnCount: 1,
      totalTokens: 200,
      latestRequestTokens: 250,
      latestTokensPerSecond: null,
      averageTokensPerSecond: 200
    })
  })

  it('hides speed cleanly when duration is missing and marks unknown models as unpriced', () => {
    const items: AgentJournalRenderItem[] = [
      makeTurnItem({
        turnId: 't1',
        sequence: 1,
        model: 'unknown-local-model',
        inputTokens: 1_000,
        outputTokens: 500
      })
    ]

    const withoutCustom = summarizeSessionUsage(items)
    expect(withoutCustom.latestTokensPerSecond).toBeNull()
    expect(withoutCustom.averageTokensPerSecond).toBeNull()
    expect(withoutCustom.totalCostUsd).toBeNull()
    expect(withoutCustom.allUnpriced).toBe(true)
    expect(withoutCustom.hasUnpricedModels).toBe(true)
    expect(withoutCustom.models[0]?.costUsd).toBeNull()

    const withCustom = summarizeSessionUsage(items, {
      'unknown-local-model': { input: 1, cachedInput: 0.1, output: 2 }
    })
    expect(withCustom.allUnpriced).toBe(false)
    expect(withCustom.hasUnpricedModels).toBe(false)
    expect(withCustom.models[0]?.pricingSource).toBe('custom')
    expect(withCustom.totalCostUsd).toBeCloseTo(0.002, 6)
  })
})
