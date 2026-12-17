import { describe, expect, it } from 'vitest'
import {
  evaluateAiConnectivityItem,
  classifyMuyuAiEndpointResponse
} from './evaluate-ai-connectivity'
import { evaluateDnsLeakItem } from './evaluate-dns-leak-item'
import { evaluateMuyuEnvironmentCheck } from './evaluate-environment-check'
import { classifyIpStabilityVerdict, summarizeBurstSamples } from './evaluate-ip-stability-item'
import { evaluateProxyIpItem, isUsableProxyIpRegion } from './evaluate-proxy-ip-item'
import type {
  MuyuAiConnectivity,
  MuyuEnvironmentRoute,
  MuyuIpSample,
  MuyuLocalEnvironment,
  MuyuProxyIp
} from './environment-check-types'

const directRoute: MuyuEnvironmentRoute = { kind: 'none', takeover: false }
const blockedRoute: MuyuEnvironmentRoute = { kind: 'none', takeover: true }

function proxyIp(overrides: Partial<MuyuProxyIp> = {}): MuyuProxyIp {
  return {
    ip: '203.0.113.10',
    countryCode: 'US',
    countryName: 'United States',
    region: 'California',
    city: 'Los Angeles',
    timezone: 'America/Los_Angeles',
    utcOffsetMinutes: -480,
    languages: ['en'],
    isp: 'Comcast Cable',
    asn: 7922,
    hostingKind: 'isp',
    coordinates: { latitude: 34.05, longitude: -118.24 },
    ...overrides
  }
}

function localEnvironment(overrides: Partial<MuyuLocalEnvironment> = {}): MuyuLocalEnvironment {
  return {
    platform: 'darwin',
    locationServicesState: 'disabled',
    timezone: 'America/Los_Angeles',
    rawTimezoneName: 'America/Los_Angeles',
    utcOffsetMinutes: -480,
    regionCode: 'US',
    geolocationCountryCode: null,
    geolocationCoordinates: null,
    systemLanguage: 'en-US',
    systemLocale: 'en_US.UTF-8',
    ...overrides
  }
}

function aiConnectivity(overrides: Partial<MuyuAiConnectivity> = {}): MuyuAiConnectivity {
  return {
    endpoints: [
      {
        id: 'claude',
        label: 'Claude',
        host: 'api.anthropic.com',
        status: 'reachable',
        latencyMs: 120,
        httpStatus: 401
      }
    ],
    clockSkewMs: 0,
    ...overrides
  }
}

function sample(ip: string, countryCode: string | null, at: number): MuyuIpSample {
  return {
    ip,
    countryCode,
    family: ip.includes(':') ? 'ipv6' : 'ipv4',
    host: 'claude.ai',
    latencyMs: 10,
    at
  }
}

describe('proxy ip item', () => {
  it('passes for a residential US exit', () => {
    expect(evaluateProxyIpItem(directRoute, proxyIp()).status).toBe('pass')
  })

  it('warns when there is no proxy under a takeover policy', () => {
    const item = evaluateProxyIpItem(blockedRoute, null)
    expect(item.reason).toBe('no-proxy')
    expect(item.status).toBe('warn')
  })

  it('marks mainland China and Hong Kong independently', () => {
    expect(evaluateProxyIpItem(directRoute, proxyIp({ countryCode: 'CN' })).mainlandChina).toBe(
      true
    )
    const hk = evaluateProxyIpItem(
      directRoute,
      proxyIp({ countryCode: 'HK', countryName: 'Hong Kong' })
    )
    expect(hk.mainlandChina).toBe(false)
    expect(hk.reason).toBe('restricted-region')
  })

  it('warns on datacenter hosting and DNS mismatch', () => {
    expect(evaluateProxyIpItem(directRoute, proxyIp({ hostingKind: 'datacenter' })).reason).toBe(
      'datacenter-ip'
    )
    expect(evaluateProxyIpItem(directRoute, proxyIp({ dnsCountryCode: 'SG' })).reason).toBe(
      'dns-mismatch'
    )
  })

  it('treats restricted regions as unusable for auto fix', () => {
    expect(isUsableProxyIpRegion(proxyIp())).toBe(true)
    expect(isUsableProxyIpRegion(proxyIp({ countryCode: 'RU' }))).toBe(false)
  })
})

describe('dns leak item', () => {
  it('passes when every resolver matches the exit country', () => {
    expect(
      evaluateDnsLeakItem(directRoute, proxyIp(), {
        mode: 'proxy-app',
        dohCountryCode: 'US',
        resolvers: [{ ip: '9.9.9.9', countryCode: 'US', countryName: 'United States', isp: null }]
      }).status
    ).toBe('pass')
  })

  it('flags a mainland resolver as a mainland warning', () => {
    const item = evaluateDnsLeakItem(directRoute, proxyIp(), {
      mode: 'direct',
      dohCountryCode: 'US',
      resolvers: [{ ip: '114.114.114.114', countryCode: 'CN', countryName: 'China', isp: null }]
    })
    expect(item.status).toBe('warn')
    expect(item.mainlandChina).toBe(true)
  })

  it('flags a different country as a mismatch', () => {
    expect(
      evaluateDnsLeakItem(directRoute, proxyIp(), {
        mode: 'proxy-app',
        dohCountryCode: 'US',
        resolvers: [{ ip: '1.1.1.1', countryCode: 'SG', countryName: 'Singapore', isp: null }]
      }).reason
    ).toBe('dns-mismatch')
  })
})

describe('ip stability', () => {
  it('classifies a rotating burst', () => {
    const summary = summarizeBurstSamples([
      sample('203.0.113.1', 'US', 1),
      sample('198.51.100.7', 'US', 2)
    ])
    expect(summary.distinctIps).toBe(2)
    expect(
      classifyIpStabilityVerdict({
        currentIp: '198.51.100.7',
        currentIpSince: 1,
        updatedAt: 2,
        burstSampleCount: 2,
        burstDistinctIps: summary.distinctIps,
        burstDistinctCountries: summary.distinctCountries,
        transitions24h: 1,
        distinctIps30d: 2,
        countryJumps24h: 0,
        countryJumps7d: 0,
        dualStackFlap: false
      })
    ).toBe('rotating-ip')
  })

  it('classifies dual stack flapping ahead of rotation', () => {
    const summary = summarizeBurstSamples([
      sample('203.0.113.1', 'US', 1),
      sample('2001:db8::1', 'US', 2)
    ])
    expect(summary.dualStackFlap).toBe(true)
    expect(
      classifyIpStabilityVerdict({
        currentIp: '2001:db8::1',
        currentIpSince: 1,
        updatedAt: 2,
        burstSampleCount: 2,
        burstDistinctIps: summary.distinctIps,
        burstDistinctCountries: summary.distinctCountries,
        transitions24h: 1,
        distinctIps30d: 2,
        countryJumps24h: 0,
        countryJumps7d: 0,
        dualStackFlap: true
      })
    ).toBe('dual-stack-flap')
  })

  it('keeps same-subnet drift out of the rotating verdict', () => {
    const summary = summarizeBurstSamples([
      sample('203.0.113.1', 'US', 1),
      sample('203.0.113.99', 'US', 2)
    ])
    expect(summary.sameSubnetOnly).toBe(true)
  })
})

describe('ai connectivity', () => {
  it('reads an auth challenge as reachable', () => {
    expect(classifyMuyuAiEndpointResponse(401, '')).toBe('reachable')
    expect(
      classifyMuyuAiEndpointResponse(403, '{"error":{"message":"unregistered callers"}}')
    ).toBe('reachable')
  })

  it('reads a region block as blocked', () => {
    expect(classifyMuyuAiEndpointResponse(403, 'Request not allowed')).toBe('region-blocked')
    expect(classifyMuyuAiEndpointResponse(451, '')).toBe('region-blocked')
  })

  it('warns when an external Claude desktop is running', () => {
    const item = evaluateAiConnectivityItem(
      directRoute,
      proxyIp(),
      aiConnectivity(),
      localEnvironment({ externalClaudeDesktopRunning: true })
    )
    expect(item.reason).toBe('external-claude-desktop')
  })
})

describe('environment check report', () => {
  it('keeps the Muyu item order and aggregates flags', () => {
    const report = evaluateMuyuEnvironmentCheck({
      route: directRoute,
      proxyIp: proxyIp(),
      local: localEnvironment(),
      aiConnectivity: aiConnectivity(),
      dnsLeak: {
        mode: 'proxy-app',
        dohCountryCode: 'US',
        resolvers: [{ ip: '9.9.9.9', countryCode: 'US', countryName: 'United States', isp: null }]
      }
    })
    expect(report.items.map((item) => item.id)).toEqual([
      'proxy-ip',
      'ip-stability',
      'dns-leak',
      'location-services',
      'timezone',
      'location-match',
      'system-language',
      'ai-connectivity'
    ])
    expect(report.allPassed).toBe(true)
    expect(report.hasAnyWarning).toBe(false)
    expect(report.hasMainlandChinaWarning).toBe(false)
  })

  it('flags a mainland local timezone against a US exit', () => {
    const report = evaluateMuyuEnvironmentCheck({
      route: directRoute,
      proxyIp: proxyIp(),
      local: localEnvironment({
        timezone: 'Asia/Shanghai',
        rawTimezoneName: 'Asia/Shanghai',
        utcOffsetMinutes: 480
      }),
      aiConnectivity: aiConnectivity()
    })
    const timezone = report.items.find((item) => item.id === 'timezone')
    expect(timezone?.status).toBe('warn')
    expect(timezone?.mainlandChina).toBe(true)
    expect(report.hasMainlandChinaWarning).toBe(true)
  })

  it('falls back to the AI connectivity DNS leak when no leak is passed', () => {
    const report = evaluateMuyuEnvironmentCheck({
      route: directRoute,
      proxyIp: proxyIp(),
      local: localEnvironment(),
      aiConnectivity: aiConnectivity({
        dnsLeak: {
          mode: 'direct',
          dohCountryCode: 'CN',
          resolvers: [{ ip: '223.5.5.5', countryCode: 'CN', countryName: 'China', isp: null }]
        }
      })
    })
    expect(report.dnsLeak?.dohCountryCode).toBe('CN')
    const ai = report.items.find((item) => item.id === 'ai-connectivity')
    expect(ai?.reason).toBe('ai-dns-leak')
    expect(ai?.mainlandChina).toBe(true)
  })
})

it('prioritizes WSL bridge failure over shell overrides when all endpoints respond', () => {
  const local = localEnvironment({ shellDotfileConflicts: ['~/.zshrc · TZ'] })
  expect(evaluateAiConnectivityItem(directRoute, proxyIp(), aiConnectivity(), local).reason).toBe(
    'shell-dotfile-conflict'
  )
  expect(
    evaluateAiConnectivityItem(directRoute, proxyIp(), aiConnectivity(), {
      ...local,
      wslProxyBridgeUnavailable: true
    }).reason
  ).toBe('wsl-proxy-bridge')
})

it('reports missing local data separately from blocked network checks', () => {
  const report = evaluateMuyuEnvironmentCheck({
    route: blockedRoute,
    proxyIp: null,
    local: localEnvironment({
      locationServicesState: 'unavailable',
      timezone: null,
      regionCode: null,
      systemLanguage: null,
      systemLocale: null
    }),
    aiConnectivity: null
  })
  expect(report.items.map((entry) => entry.status)).toEqual([
    'warn',
    'warn',
    'warn',
    'unavailable',
    'unavailable',
    'unavailable',
    'unavailable',
    'warn'
  ])
})
