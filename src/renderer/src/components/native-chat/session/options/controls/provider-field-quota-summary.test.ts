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
    'modelRoute.quotaApiBadge': '按量计费',
    'modelRoute.apiKeyAccount': 'API 密钥配置',
    'modelRoute.quotaNoWindowCap': '随时可用',
    'modelRoute.quotaApiTooltip': '按实际用量计费，没有 5 小时或每周固定额度限制，可放心使用。',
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
  it('matches the active Antigravity quota pool to currentModel while keeping all pools in tooltip', () => {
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
          name: 'Gemini Models · Weekly',
          usedPercent: 18,
          windowMinutes: 10080,
          resetsAt: null,
          resetDescription: null
        },
        {
          name: 'Claude and GPT models · 5h',
          usedPercent: 55,
          windowMinutes: 300,
          resetsAt: null,
          resetDescription: null
        },
        {
          name: 'Claude and GPT models · Weekly',
          usedPercent: 28,
          windowMinutes: 10080,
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
      poolLabel: 'Gemini',
      primaryDuration: '5h',
      secondaryDuration: '7d',
      secondaryPercent: 82,
      leftLabel: '5h 63%',
      rightLabel: '7d 82%',
      tooltipLines: [
        'Gemini 5小时 63% · Gemini 每周 82%',
        'Claude/GPT 5小时 45% · Claude/GPT 每周 72%'
      ]
    })

    const claudeSummary = buildProviderFieldQuotaSummary({
      app: 'antigravity',
      reading,
      currentModel: 'claude-sonnet-5',
      t: zhT
    })
    expect(claudeSummary).toEqual({
      tone: 'warning',
      headerBadge: '剩 45%',
      progressPercent: 45,
      poolLabel: 'Claude',
      primaryDuration: '5h',
      secondaryDuration: '7d',
      secondaryPercent: 72,
      leftLabel: '5h 45%',
      rightLabel: '7d 72%',
      tooltipLines: [
        'Gemini 5小时 63% · Gemini 每周 82%',
        'Claude/GPT 5小时 45% · Claude/GPT 每周 72%'
      ]
    })
  })

  it('uses compact English 5h/7d labels for Codex/Claude and keeps reset countdown in tooltip', () => {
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

    expect(formatQuotaResetCountdown(now + 100 * 60_000, now, zhT)).toBe('1h40min重置')
    expect(formatQuotaResetCountdown(now + 5 * 60_000, now, zhT)).toBe('5min重置')

    const summary = buildProviderFieldQuotaSummary({
      app: 'codex',
      reading,
      now,
      t: zhT
    })
    expect(summary).toEqual({
      tone: 'critical',
      headerBadge: '仅剩 12%',
      progressPercent: 12,
      primaryDuration: '5h',
      secondaryDuration: '7d',
      secondaryPercent: 74,
      leftLabel: '5h 12%',
      rightLabel: '7d 74%',
      tooltipLines: ['5小时 12% · 每周 74%', '1h40min重置']
    })
  })

  it('distinguishes 0% depleted grey from refresh-failed -- grey dashed state', () => {
    const depletedSummary = buildProviderFieldQuotaSummary({
      app: 'codex',
      reading: {
        provider: 'codex',
        status: 'ok',
        session: { usedPercent: 100, windowMinutes: 300, resetsAt: null, resetDescription: null },
        weekly: { usedPercent: 60, windowMinutes: 10080, resetsAt: null, resetDescription: null },
        updatedAt: 1,
        error: null
      },
      t: zhT
    })
    expect(depletedSummary?.tone).toBe('depleted')
    expect(depletedSummary?.headerBadge).toBe('仅剩 0%')

    const failedSummary = buildProviderFieldQuotaSummary({
      app: 'codex',
      reading: {
        provider: 'codex',
        status: 'error',
        session: null,
        weekly: null,
        updatedAt: 1,
        error: 'Network timeout'
      },
      t: zhT
    })
    expect(failedSummary).toEqual({
      tone: 'failed',
      headerBadge: '--',
      progressPercent: null,
      leftLabel: '5h --',
      rightLabel: '7d --',
      tooltipLines: ['Network timeout']
    })
  })

  it('never shows the API badge for an account-login provider with stale API metadata', () => {
    const summary = buildProviderFieldQuotaSummary({
      app: 'codex',
      provider: {
        id: 'account:system',
        name: 'me@example.com',
        current: true,
        authentication: 'api',
        models: []
      },
      reading: {
        provider: 'codex',
        status: 'ok',
        session: { usedPercent: 32, windowMinutes: 300, resetsAt: null, resetDescription: null },
        weekly: { usedPercent: 18, windowMinutes: 10080, resetsAt: null, resetDescription: null },
        updatedAt: 1,
        error: null
      },
      t: zhT
    })
    expect(summary?.headerBadge).toBe('剩 68%')
    expect(summary?.leftLabel).toBe('5h 68%')
    expect(summary?.headerBadge).not.toContain('API')

    const gatewaySummary = buildProviderFieldQuotaSummary({
      app: 'antigravity',
      provider: {
        id: 'antigravity-account:acct-1',
        label: 'me@example.com',
        name: 'me@example.com',
        current: true,
        authentication: 'api',
        models: []
      } as never,
      reading: {
        provider: 'antigravity',
        status: 'ok',
        session: null,
        weekly: null,
        updatedAt: 1,
        error: null,
        buckets: [
          {
            name: 'Gemini Models · 5h',
            usedPercent: 25,
            windowMinutes: 300,
            resetsAt: null,
            resetDescription: null
          }
        ]
      },
      t: zhT
    })
    expect(gatewaySummary?.headerBadge).not.toContain('API')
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
      headerBadge: '按量计费',
      progressPercent: null,
      leftLabel: 'gemini-4-neon',
      rightLabel: '随时可用',
      tooltipLines: ['按实际用量计费，没有 5 小时或每周固定额度限制，可放心使用。']
    })
  })
})
