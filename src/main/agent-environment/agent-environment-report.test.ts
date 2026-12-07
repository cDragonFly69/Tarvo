import { expect, test } from 'vitest'
import type { SystemEnvironmentSnapshot } from '../../shared/agent-environment/agent-environment-types'
import type { AgentEnvironmentNetwork } from './agent-environment-network'
import { buildAgentEnvironmentReport } from './agent-environment-report'

const snapshot: SystemEnvironmentSnapshot = {
  platform: 'darwin',
  configurable: true,
  preferences: { timezone: 'Asia/Shanghai', locale: 'zh_CN', languages: ['zh-CN'] },
  effectiveLocale: 'zh_CN',
  effectiveLanguages: ['zh-CN'],
  locationServices: 'enabled'
}
const network: AgentEnvironmentNetwork = {
  egress: { ip: '203.0.113.9', country: 'CN', timezone: 'Asia/Shanghai', locale: 'zh-CN' },
  apiStatus: 401,
  route: { kind: 'direct' },
  routeSignature: 'synthetic-route',
  sameRoute: true
}

test('matching mainland settings retain their signals without creating redundant changes', () => {
  const report = buildAgentEnvironmentReport('claude', snapshot, network)
  expect(report.checks.filter((check) => check.mainland).map((check) => check.id)).toEqual([
    'egress',
    'timezone',
    'region',
    'language'
  ])
  expect(report.changes).toEqual([])
  expect(report.checks.find((check) => check.id === 'egress')?.regionRestricted).toBe(true)
  expect(report.checks.find((check) => check.id === 'connectivity')).toMatchObject({
    status: 'ok',
    actual: 'HTTP 401',
    detail: 'anonymousOnly'
  })
})

test.each(['zh', 'zh-Hans', 'zh-SG', 'zh-Hant-TW', 'zh-HK'])(
  '%s alone is not a mainland settings signal',
  (language) => {
    const report = buildAgentEnvironmentReport(
      'claude',
      {
        ...snapshot,
        preferences: { timezone: 'Asia/Singapore', locale: 'en_SG', languages: [language] },
        effectiveLocale: 'en_SG',
        effectiveLanguages: [language]
      },
      { ...network, egress: null }
    )
    expect(report.checks.some((check) => check.mainland)).toBe(false)
  }
)

test('timezone aliases are canonicalized before detecting the setting', () => {
  const report = buildAgentEnvironmentReport(
    'claude',
    {
      ...snapshot,
      preferences: { ...snapshot.preferences, timezone: 'PRC' }
    },
    network
  )
  expect(report.checks.find((check) => check.id === 'timezone')?.mainland).toBe(true)
})

test('a Claude restriction does not become a policy claim about other agents', () => {
  const hongKong = { ...network, egress: { ...network.egress!, country: 'HK' } }
  expect(
    buildAgentEnvironmentReport('claude', snapshot, hongKong).checks[0]?.regionRestricted
  ).toBe(true)
  for (const agent of ['codex', 'gemini'] as const) {
    expect(
      buildAgentEnvironmentReport(agent, snapshot, hongKong).checks[0]?.regionRestricted
    ).toBeUndefined()
  }
})

test('unconfirmed routes never propose system changes', () => {
  const report = buildAgentEnvironmentReport('claude', snapshot, {
    ...network,
    sameRoute: false,
    egress: { ...network.egress!, country: 'US', timezone: 'America/Los_Angeles', locale: 'en-US' }
  })
  expect(report.changes).toEqual([])
  expect(report.checks[0]).toMatchObject({ status: 'warning', detail: 'routeUnconfirmed' })
})
