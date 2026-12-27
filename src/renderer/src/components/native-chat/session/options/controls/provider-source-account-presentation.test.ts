import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInstance } from 'i18next'
import { describe, expect, it } from 'vitest'
import type { ProviderRateLimits } from '../../../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { CcSwitchProvider } from '../../../../../../../shared/cc-switch/cc-switch-types'
import {
  buildProviderSourceQuotaRings,
  describeProviderSourceFailure,
  partitionAndSortProviderSources,
  resolveProviderTierBadge
} from './provider-source-account-presentation'

function makeAntigravityReading(
  geminiUsed: number,
  claudeUsed: number,
  planType = 'ultra'
): ProviderRateLimits {
  return {
    provider: 'antigravity',
    session: null,
    weekly: null,
    planType,
    updatedAt: 1,
    error: null,
    status: 'ok',
    buckets: [
      {
        name: 'Gemini Models · 5h',
        usedPercent: geminiUsed,
        windowMinutes: 300,
        resetsAt: null,
        resetDescription: '2h 18m'
      },
      {
        name: 'Claude and GPT Models · 5h',
        usedPercent: claudeUsed,
        windowMinutes: 300,
        resetsAt: null,
        resetDescription: '2h 18m'
      }
    ]
  }
}

describe('provider-source-account-presentation', () => {
  it('resolves premium membership tier badges from planType', () => {
    expect(resolveProviderTierBadge('ultra')).toEqual({ label: 'ULTRA', variant: 'ultra' })
    expect(resolveProviderTierBadge('max_20x')).toEqual({ label: 'MAX 20×', variant: 'ultra' })
    expect(resolveProviderTierBadge('pro')).toEqual({ label: 'PRO', variant: 'pro' })
    expect(resolveProviderTierBadge('plus')).toEqual({ label: 'PLUS', variant: 'plus' })
    expect(resolveProviderTierBadge('free')).toEqual({ label: 'FREE', variant: 'free' })
    expect(resolveProviderTierBadge(null)).toBeNull()
  })

  it('builds separated Gemini and Claude rings with critical dashed flag at 1-15%', () => {
    const rings = buildProviderSourceQuotaRings(makeAntigravityReading(88, 50))
    expect(rings.map((r) => [r.tag, r.remainingPercent, r.isCriticalDashed])).toEqual([
      ['Gemini', 12, true],
      ['Claude', 50, false]
    ])
  })

  it('sorts current first, then 5h remaining descending, and sinks failed accounts with reasons', () => {
    const providers: CcSwitchProvider[] = [
      { id: 'a-depleted', name: 'depleted@a', current: false, subscription: true, models: [] },
      { id: 'a-failed', name: 'failed@a', current: false, subscription: true, models: [] },
      { id: 'a-mid', name: 'mid@a', current: true, subscription: true, models: [] },
      { id: 'a-full', name: 'full@a', current: false, subscription: true, models: [] }
    ]
    const readings: Record<string, ProviderRateLimits> = {
      'a-depleted': makeAntigravityReading(100, 63),
      'a-failed': {
        provider: 'antigravity',
        session: null,
        weekly: null,
        updatedAt: 1,
        error: '401 Unauthorized',
        status: 'error',
        usageMetadata: { failureKind: 'stale-token' }
      },
      'a-mid': makeAntigravityReading(22, 80),
      'a-full': makeAntigravityReading(0, 12)
    }

    const { healthy, failed } = partitionAndSortProviderSources(providers, {
      currentId: 'a-mid',
      rateLimitsFor: (p) => readings[p.id] ?? null
    })
    expect(healthy.map((p) => p.id)).toEqual(['a-mid', 'a-full', 'a-depleted'])
    expect(failed.map((p) => p.id)).toEqual(['a-failed'])
    expect(describeProviderSourceFailure(readings['a-failed'], undefined)).toEqual({
      reason: '登录凭证已失效，需重新认证',
      action: 'reauth'
    })
  })

  it('localizes known English unavailableReason strings into plain Chinese copy', async () => {
    const translation = JSON.parse(
      readFileSync(join(process.cwd(), 'src/renderer/src/i18n/locales/zh.json'), 'utf8')
    )
    const local = createInstance()
    await local.init({ lng: 'zh', resources: { zh: { translation } } })
    const zh = (key: string) => local.t(key)
    expect(
      describeProviderSourceFailure(null, 'This provider uses an unsupported API.', zh)
    ).toEqual({
      reason: '当前提供商配置的接口协议暂不支持',
      action: 'reauth'
    })
    expect(
      describeProviderSourceFailure(null, 'This provider does not have a usable API key.', zh)
    ).toEqual({
      reason: '缺少可用的 API 密钥，请检查配置',
      action: 'reauth'
    })
  })
})
