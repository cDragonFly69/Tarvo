import { defineFixture } from '../../../component-fixtures/component-fixture'
import { getDefaultSettings } from '../../../../../shared/tavro-profiles/constants'
import { useAppStore } from '@/store'
import type { AppState } from '@/store/types'
import type { UsageRange } from '../usage-overview-types'
import { openT3UsageModal, T3UsageModalHost, type T3UsageModalTab } from './T3UsageModal'
import { installUsageLogAccountFixtures } from '../usage-log-account.fixture-support'

const NOW = Date.UTC(2026, 11, 3, 4, 32)
const HOUR = 3_600_000
const CODEX_COSTS = [
  18, 22, 14, 180, 32, 85, 28, 44, 120, 62, 195, 290, 145, 340, 220, 185, 68, 1240, 1780, 910, 1420
]
const CLAUDE_COSTS = [
  6, 10, 8, 14, 18, 12, 9, 25, 34, 48, 82, 56, 38, 94, 44, 28, 18, 22, 16, 12, 10
]

function periods(range: UsageRange, values: number[]) {
  const count = range === '24h' ? 24 : range === 'all' ? 90 : Number.parseInt(range, 10)
  return Array.from({ length: count }, (_, index) => {
    const at = new Date(
      NOW - (count - index - (range === '24h' ? 0 : 1)) * (range === '24h' ? HOUR : 24 * HOUR)
    )
    const cost = values.at(index - count) ?? 0
    return { day: at.toISOString().slice(0, 10), hour: at.toISOString(), cost }
  })
}

function details(cost: number) {
  return {
    categoryCostUsd: {
      input: cost * 0.35,
      cacheRead: cost * 0.42,
      cacheWrite: cost * 0.04,
      output: cost * 0.19
    },
    cacheSavingsUsd: cost * 4.2
  }
}

function usageState(range: UsageRange): Partial<AppState> {
  const codexPeriods = periods(range, CODEX_COSTS)
  const claudePeriods = periods(range, CLAUDE_COSTS)
  const codexAmounts = (cost: number) => ({
    inputTokens: Math.round(cost * 600000),
    cachedInputTokens: Math.round(cost * 550000),
    outputTokens: Math.round(cost * 4000),
    reasoningOutputTokens: Math.round(cost * 1000),
    totalTokens: Math.round(cost * 604000),
    estimatedCostUsd: cost,
    hasUnpricedUsage: false
  })
  const claudeAmounts = (cost: number) => ({
    inputTokens: Math.round(cost * 20000),
    cacheReadTokens: Math.round(cost * 150000),
    cacheWriteTokens: Math.round(cost * 5000),
    outputTokens: Math.round(cost * 2000),
    estimatedCostUsd: cost,
    hasUnpricedUsage: false
  })
  const codexCost = codexPeriods.reduce((sum, point) => sum + point.cost, 0)
  const claudeCost = claudePeriods.reduce((sum, point) => sum + point.cost, 0)
  const codexDaily = codexPeriods.map((point) => ({ day: point.day, ...codexAmounts(point.cost) }))
  const claudeDaily = claudePeriods.map((point) => ({
    day: point.day,
    ...claudeAmounts(point.cost)
  }))
  const codexHourly =
    range === '24h'
      ? codexPeriods.map((point) => ({ hour: point.hour, ...codexAmounts(point.cost) }))
      : []
  const claudeHourly =
    range === '24h'
      ? claudePeriods.map((point) => ({ hour: point.hour, ...claudeAmounts(point.cost) }))
      : []
  const window =
    range === '24h'
      ? {
          sinceTime: new Date(NOW - 24 * HOUR).toISOString(),
          untilTime: new Date(NOW).toISOString()
        }
      : undefined
  const common = { scope: 'all' as const, range, topProject: 'Synthetic fixture' }
  const scan = {
    enabled: true,
    isScanning: false,
    lastScanStartedAt: NOW,
    lastScanCompletedAt: NOW,
    lastScanError: null
  }
  return {
    claudeUsageScope: 'all',
    codexUsageScope: 'all',
    openCodeUsageScope: 'all',
    museUsageScope: 'all',
    claudeUsageRange: range,
    codexUsageRange: range,
    openCodeUsageRange: range,
    museUsageRange: range,
    claudeUsageWindow: window,
    codexUsageWindow: window,
    openCodeUsageWindow: window,
    museUsageWindow: window,
    claudeUsageFailure: null,
    codexUsageFailure: null,
    openCodeUsageFailure: null,
    museUsageFailure: null,
    claudeUsageScanState: { ...scan, hasAnyClaudeData: true },
    codexUsageScanState: { ...scan, hasAnyCodexData: true },
    openCodeUsageScanState: { ...scan, enabled: false, hasAnyOpenCodeData: false },
    museUsageScanState: { ...scan, enabled: false, hasAnyMuseData: false },
    claudeUsageSummary: {
      ...common,
      ...claudeAmounts(claudeCost),
      costDetails: details(claudeCost),
      sessions: 97,
      turns: 820,
      zeroCacheReadTurns: 0,
      cacheReuseRate: 0.86,
      hasUnpricedModels: false,
      topModel: 'claude-sonnet-4-6',
      hasAnyClaudeData: true
    },
    codexUsageSummary: {
      ...common,
      ...codexAmounts(codexCost),
      costDetails: details(codexCost),
      sessions: 736,
      events: 4120,
      hasUnpricedModels: false,
      topModel: 'gpt-6-astra',
      hasAnyCodexData: true
    },
    openCodeUsageSummary: null,
    museUsageSummary: null,
    claudeUsageDaily: claudeDaily,
    codexUsageDaily: codexDaily,
    openCodeUsageDaily: [],
    museUsageDaily: [],
    claudeUsageHourly: claudeHourly,
    codexUsageHourly: codexHourly,
    openCodeUsageHourly: [],
    museUsageHourly: [],
    claudeUsageModelBreakdown: [
      {
        key: 'claude-sonnet-4-6',
        label: 'claude-sonnet-4-6',
        sessions: 97,
        turns: 820,
        ...claudeAmounts(claudeCost),
        costDetails: details(claudeCost),
        daily: claudeDaily,
        hourly: claudeHourly
      }
    ],
    codexUsageModelBreakdown: ['gpt-6-astra', 'gpt-5.4'].map((model, modelIndex) => {
      const modelPoints = codexPeriods.map((point, index) => ({
        ...point,
        cost: point.cost * (index % 2 === modelIndex ? 0.8 : 0.2)
      }))
      const cost = modelPoints.reduce((sum, point) => sum + point.cost, 0)
      return {
        key: model,
        label: model,
        sessions: 368,
        events: 2060,
        ...codexAmounts(cost),
        costDetails: details(cost),
        hasInferredPricing: false,
        daily: modelPoints.map((point) => ({ day: point.day, ...codexAmounts(point.cost) })),
        hourly:
          range === '24h'
            ? modelPoints.map((point) => ({ hour: point.hour, ...codexAmounts(point.cost) }))
            : []
      }
    }),
    openCodeUsageModelBreakdown: [],
    museUsageModelBreakdown: []
  }
}

function fixture(
  tab: T3UsageModalTab,
  range: UsageRange = '90d',
  overrides: Partial<AppState> = {}
) {
  const observe = () => () => {}
  const setRange = async (next: UsageRange) => {
    useAppStore.setState({ ...usageState(next), antigravityUsageRange: next, ...overrides })
  }
  return defineFixture({
    width: 1616,
    render: () => <T3UsageModalHost />,
    interact: () => openT3UsageModal(tab),
    store: {
      settings: { ...getDefaultSettings('/fixture'), uiLanguage: 'zh' },
      ...usageState(range),
      antigravityUsageScope: 'all',
      antigravityUsageRange: range,
      observeClaudeUsage: observe,
      observeCodexUsage: observe,
      observeOpenCodeUsage: observe,
      observeMuseUsage: observe,
      observeAntigravityUsage: observe,
      antigravityUsageScanState: {
        enabled: false,
        isScanning: false,
        lastScanStartedAt: null,
        lastScanCompletedAt: null,
        lastScanError: null,
        hasAnyAntigravityData: false
      },
      setAntigravityUsageRange: setRange,
      setAntigravityUsageScope: async () => {},
      refreshAntigravityUsage: async () => {},
      setClaudeUsageRange: setRange,
      setCodexUsageRange: setRange,
      setOpenCodeUsageRange: setRange,
      setMuseUsageRange: setRange,
      setClaudeUsageScope: async () => {},
      setCodexUsageScope: async () => {},
      setOpenCodeUsageScope: async () => {},
      setMuseUsageScope: async () => {},
      refreshClaudeUsage: async () => {},
      refreshCodexUsage: async () => {},
      refreshOpenCodeUsage: async () => {},
      refreshMuseUsage: async () => {},
      refreshRateLimits: async () => {},
      ...overrides
    }
  })
}

export const costOverview = fixture('cost')
export const tokensOverview = fixture('tokens')
export const hourlyOverview = fixture('cost', '24h')
export const limitsOverview = fixture('limits')

function antigravityUsageState(measured: boolean): Partial<AppState> {
  const amounts = {
    inputTokens: measured ? 10000 : 0,
    cachedInputTokens: measured ? 3500 : 0,
    cacheWriteInputTokens: measured ? 500 : 0,
    outputTokens: measured ? 2000 : 0,
    reasoningOutputTokens: 0,
    totalTokens: measured ? 12000 : 0,
    estimatedCostUsd: null,
    hasUnpricedUsage: true
  }
  const daily = measured ? [{ day: '2026-12-03', ...amounts }] : []
  return {
    antigravityUsageScanState: {
      enabled: true,
      isScanning: false,
      lastScanStartedAt: NOW,
      lastScanCompletedAt: NOW,
      lastScanError: null,
      hasAnyAntigravityData: true
    },
    antigravityUsageSummary: {
      ...amounts,
      scope: 'all',
      range: '30d',
      sessions: 3,
      events: measured ? 6 : 28,
      topModel: measured ? 'gemini-4-neon' : null,
      topProject: 'Synthetic fixture',
      hasUnpricedModels: true,
      hasAnyAntigravityData: true,
      measuredUsageEvents: measured ? 5 : 0,
      missingUsageEvents: measured ? 1 : 28
    },
    antigravityUsageDaily: daily,
    antigravityUsageModelBreakdown: measured
      ? [
          {
            ...amounts,
            key: 'gemini-4-neon',
            label: 'gemini-4-neon',
            sessions: 3,
            events: 5,
            hasInferredPricing: false,
            daily
          }
        ]
      : []
  }
}

export const antigravityTokens = fixture('tokens', '30d', antigravityUsageState(true))

export const geminiUnpriced = fixture('cost', '30d', antigravityUsageState(true))

export const geminiMissing = fixture('cost', '30d', antigravityUsageState(false))

export const geminiOnly = fixture('cost', '30d', {
  ...antigravityUsageState(true),
  claudeUsageSummary: null,
  codexUsageSummary: null,
  claudeUsageDaily: [],
  codexUsageDaily: [],
  claudeUsageModelBreakdown: [],
  codexUsageModelBreakdown: []
})

export const geminiByDay = defineFixture({
  ...geminiOnly,
  interact: async () => {
    openT3UsageModal('cost')
    await new Promise(requestAnimationFrame)
    const button = [...document.querySelectorAll('button')].find(
      (entry) => entry.textContent === '天'
    )
    if (!button) {
      throw new Error('Usage day toggle is missing')
    }
    button.click()
  }
})

export const logOverview = defineFixture({
  ...fixture('log'),
  store: {
    ...fixture('log').store,
    antigravityUsageScanState: {
      enabled: true,
      isScanning: false,
      lastScanStartedAt: NOW,
      lastScanCompletedAt: NOW,
      lastScanError: null,
      hasAnyAntigravityData: true
    }
  },
  setup: () => {
    installUsageLogAccountFixtures()
    for (const key of [
      'claudeUsage',
      'codexUsage',
      'openCodeUsage',
      'museUsage',
      'antigravityUsage'
    ] as const) {
      Reflect.set(window.api[key], 'getUsageLog', async () =>
        key === 'antigravityUsage'
          ? [
              {
                id: 'synthetic-agy-known',
                provider: 'antigravity',
                sessionId: '9df7b3ea-9d82-4012-94e5-bb07df49c455',
                timestamp: new Date(NOW).toISOString(),
                model: 'gemini-4-neon-h',
                source: 'antigravity-cli',
                account: 'recorded.google@example.com',
                inputTokens: 2400,
                cachedInputTokens: 600,
                cacheWriteTokens: 0,
                outputTokens: 400,
                totalTokens: 3400,
                costUsd: null
              },
              {
                id: 'synthetic-agy-unknown',
                provider: 'antigravity',
                sessionId: 'e99f9a16-2294-4311-aab2-429f8e95dc17',
                timestamp: new Date(NOW - 60000).toISOString(),
                model: 'gemini-4-neon-h',
                source: 'antigravity-cli',
                inputTokens: null,
                cachedInputTokens: null,
                cacheWriteTokens: null,
                outputTokens: null,
                totalTokens: null,
                costUsd: null
              }
            ]
          : key === 'codexUsage'
            ? [
                {
                  id: 'synthetic-codex-recorded',
                  provider: 'codex',
                  sessionId: '01a24f28-c5f7-7113-92ce-750ec55f1379',
                  timestamp: new Date(NOW - 30000).toISOString(),
                  model: 'gpt-6-astra',
                  account: 'recorded.codex@example.com',
                  inputTokens: 4190,
                  cachedInputTokens: 184000,
                  cacheWriteTokens: null,
                  outputTokens: 175,
                  totalTokens: 188365,
                  costUsd: null
                }
              ]
            : []
      )
    }
  }
})
