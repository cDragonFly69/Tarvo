import { describe, expect, it } from 'vitest'
import type { ProviderRateLimits } from '../../../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import {
  buildProviderFieldQuotaSummary,
  formatQuotaResetCountdown
} from './provider-field-quota-summary'

const zhT = ((key: string, fallback?: string, options?: Record<string, unknown>) => {
  const templates: Record<string, string> = {
    'modelRoute.quotaFiveHour': '5小时',
    'modelRoute.quotaWeekly': '每周',
    'modelRoute.quotaRemainingShort': '剩 {{percent}}%',
    'modelRoute.quotaLowShort': '仅剩 {{percent}}%',
    'modelRoute.quotaResetsIn': '{{duration}}重置',
    'modelRoute.quotaApiBadge': 'API 直连',
    'modelRoute.apiKeyAccount': 'API 密钥配置',
    'modelRoute.quotaNoWindowCap': '无窗口限额',
    'modelRoute.quotaApiTooltip': '使用 API 密钥直连，不受订阅窗口额度限制。',
    'modelRoute.signedOutAccount': '尚未登录',
    'modelRoute.providerRefreshFailed': '刷新失败'
  }
  const raw = templates[key] ?? fallback ?? key
  if (!options) {
    return raw
  }
  return raw.replace(/\{\{(\w+)\}\}/g, (_match, name: string) => String(options[name] ?? ''))
}) as NonNullable<Parameters<typeof buildProviderFieldQuotaSummary>[0]['t']>

describe('provider-field-quota-summary', () => {
  it('prioritizes the matching Antigravity pool for the current model and shows the secondary pool', () => {
    const reading: ProviderRateLimits = {
      provider: 'antigravity',
      status: 'ok',
      session: null,
      weekly: null,
      updatedAt: 1,
      error: null,
      buckets: [
        {
          name: 'Gemini Models · 5h',
          usedPercent: 37,
          windowMinutes: 300,
          resetsAt: null,
          resetDescription: null
        },
        {
          name: 'Claude and GPT models · 5h',
          usedPercent: 18,
          windowMinutes: 300,
          resetsAt: null,
          resetDescription: null
        }
      ]
    }

    const geminiSummary = buildProviderFieldQuotaSummary({
      app: 'antigravity',
      reading,
      currentModel: 'gemini-4-neon',
      t: zhT
    })
    expect(geminiSummary).toEqual({
      tone: 'healthy',
      headerBadge: '剩 63%',
      progressPercent: 63,
      leftLabel: 'Gemini 5小时 63%',
      rightLabel: 'Claude 82%',
      tooltipLines: ['Gemini 5小时 63%', 'Claude/GPT 5小时 82%']
    })

    const claudeSummary = buildProviderFieldQuotaSummary({
      app: 'antigravity',
      reading,
      currentModel: 'claude-sonnet-5',
      t: zhT
    })
    expect(claudeSummary).toMatchObject({
      tone: 'healthy',
      headerBadge: '剩 82%',
      progressPercent: 82,
      leftLabel: 'Claude 5小时 82%',
      rightLabel: 'Gemini 63%'
    })
  })

  it('switches to warning/critical tone and surfaces reset countdown when primary quota is low', () => {
    const now = 1_700_000_000_000
    const reading: ProviderRateLimits = {
      provider: 'codex',
      status: 'ok',
      session: {
        usedPercent: 88,
        windowMinutes: 300,
        resetsAt: now + 100 * 60_000,
        resetDescription: null
      },
      weekly: {
        usedPercent: 26,
        windowMinutes: 10080,
        resetsAt: null,
        resetDescription: null
      },
      updatedAt: now,
      error: null
    }

    expect(formatQuotaResetCountdown(now + 100 * 60_000, now, zhT)).toBe('1h40m重置')

    const summary = buildProviderFieldQuotaSummary({
      app: 'codex',
      reading,
      now,
      t: zhT
    })
    expect(summary).toEqual({
      tone: 'warning',
      headerBadge: '仅剩 12%',
      progressPercent: 12,
      leftLabel: '5小时 12%',
      rightLabel: '1h40m重置',
      tooltipLines: ['5小时 12% · 每周 74%', '1h40m重置']
    })
  })

  it('reports direct API key routes without subscription window bars', () => {
    const summary = buildProviderFieldQuotaSummary({
      app: 'codex',
      provider: {
        id: 'ccs-gemini-neon',
        name: 'gemini-4-neon',
        current: true,
        authentication: 'api',
        models: [{ id: 'gemini-4-neon', label: 'gemini-4-neon', reasoningLevels: [] }]
      },
      reading: null,
      t: zhT
    })
    expect(summary).toEqual({
      tone: 'neutral',
      headerBadge: 'API 直连',
      progressPercent: null,
      leftLabel: 'API 密钥配置',
      rightLabel: '无窗口限额',
      tooltipLines: ['使用 API 密钥直连，不受订阅窗口额度限制。']
    })
  })
})
