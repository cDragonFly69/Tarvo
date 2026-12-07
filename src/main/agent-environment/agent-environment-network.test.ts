import { expect, test } from 'vitest'
import type { SystemEnvironmentSnapshot } from '../../shared/agent-environment/agent-environment-types'
import type { MainHttpClient } from '../network/http-client'
import {
  checkAgentEnvironmentNetwork,
  parseAgentEnvironmentEgress
} from './agent-environment-network'
import { buildAgentEnvironmentReport } from './agent-environment-report'

const GEO = {
  ip: '203.0.113.9',
  country_code: 'US',
  timezone: 'America/Los_Angeles',
  languages: 'en-US,es-US'
}
const SYSTEM: SystemEnvironmentSnapshot = {
  platform: 'darwin',
  configurable: true,
  preferences: { timezone: 'Asia/Tokyo', locale: 'ja_JP', languages: ['ja-JP'] },
  effectiveLocale: 'ja_JP',
  effectiveLanguages: ['ja-JP'],
  locationServices: 'enabled'
}

test('untrusted geolocation cannot supply commands or malformed system settings', () => {
  expect(parseAgentEnvironmentEgress(GEO)).toEqual({
    ip: '203.0.113.9',
    country: 'US',
    timezone: 'America/Los_Angeles',
    locale: 'en-US'
  })
  for (const patch of [
    { timezone: 'UTC; touch /tmp/unwanted' },
    { timezone: 'Unknown/Timezone' },
    { languages: 'en-US\n--script' },
    { country_code: 'US;command' },
    { ip: '<script>' }
  ]) {
    expect(() => parseAgentEnvironmentEgress({ ...GEO, ...patch })).toThrow()
  }
})

test('probes omit credentials, refuse redirects and never treat anonymous HTTP as account access', async () => {
  const requests: { url: string; init?: RequestInit }[] = []
  const client: MainHttpClient = {
    proxySession: () => null,
    resolveRoute: async () => ({ kind: 'proxy', endpoint: 'http://127.0.0.1:7890' }),
    fetch: async () => {
      throw new Error('Claude must use its selected transport')
    },
    fetchClaude: async (url, init) => {
      requests.push({ url, init })
      return url.includes('ipapi.co') ? Response.json(GEO) : new Response('', { status: 401 })
    }
  }
  const network = await checkAgentEnvironmentNetwork('claude', client)
  expect(requests.map(({ url }) => url).sort()).toEqual([
    'https://api.anthropic.com/v1/models',
    'https://ipapi.co/json/'
  ])
  for (const { init } of requests) {
    expect(init?.credentials).toBe('omit')
    expect(init?.redirect).toBe('error')
    expect(init?.method).toBe('GET')
    expect(init?.headers).toEqual({ accept: 'application/json' })
    expect(init?.body).toBeUndefined()
  }
  const report = buildAgentEnvironmentReport('claude', SYSTEM, network, 1)
  expect(report.checks.find(({ id }) => id === 'connectivity')).toEqual({
    id: 'connectivity',
    status: 'ok',
    actual: 'HTTP 401',
    detail: 'anonymousOnly'
  })
  expect(report.changes).toEqual([
    { key: 'timezone', before: 'Asia/Tokyo', after: 'America/Los_Angeles' },
    { key: 'locale', before: 'ja_JP', after: 'en_US' },
    { key: 'languages', before: ['ja-JP'], after: ['en-US', 'ja-JP'] }
  ])
})

test('different PAC routes and a route changed during the probe cannot authorize configuration', async () => {
  let changing = false
  const client: MainHttpClient = {
    proxySession: () => null,
    resolveRoute: async (url) =>
      url.includes('ipapi') && !changing
        ? { kind: 'proxy', endpoint: 'http://127.0.0.1:7890' }
        : { kind: 'direct' },
    fetch: async (url) =>
      url.includes('ipapi') ? Response.json(GEO) : new Response('', { status: 403 })
  }
  const different = await checkAgentEnvironmentNetwork('codex', client)
  expect(different.sameRoute).toBe(false)
  expect(buildAgentEnvironmentReport('codex', SYSTEM, different).changes).toEqual([])
  client.fetch = async (url) => {
    changing = true
    return url.includes('ipapi') ? Response.json(GEO) : new Response('', { status: 401 })
  }
  const changed = await checkAgentEnvironmentNetwork('codex', client)
  expect(changed.routeSignature).toBeNull()
  expect(changed.route).toEqual({ kind: 'unresolved' })
  expect(buildAgentEnvironmentReport('codex', SYSTEM, changed).changes).toEqual([])
})

test('oversized IP responses stay unavailable and cannot produce system changes', async () => {
  const client: MainHttpClient = {
    proxySession: () => null,
    resolveRoute: async () => ({ kind: 'direct' }),
    fetch: async (url) =>
      url.includes('ipapi')
        ? Response.json({ ...GEO, extra: 'x'.repeat(20 * 1024) })
        : new Response('', { status: 401 })
  }
  const result = buildAgentEnvironmentReport(
    'gemini',
    SYSTEM,
    await checkAgentEnvironmentNetwork('gemini', client)
  )
  expect(result.checks.find(({ id }) => id === 'egress')?.status).toBe('unavailable')
  expect(result.checks.find(({ id }) => id === 'egress')?.failure).toEqual({
    kind: 'invalidResponse'
  })
  expect(result.changes).toEqual([])
})

test('rate-limited location lookups preserve the failure and cannot authorize system changes', async () => {
  const client: MainHttpClient = {
    proxySession: () => null,
    resolveRoute: async () => ({ kind: 'proxy', endpoint: 'http://127.0.0.1:7890' }),
    fetch: async (url) =>
      url.includes('ipapi')
        ? Response.json({ error: true, reason: 'RateLimited' }, { status: 429 })
        : new Response('', { status: 401 })
  }
  const network = await checkAgentEnvironmentNetwork('codex', client)
  const report = buildAgentEnvironmentReport('codex', SYSTEM, network)
  expect(network.egress).toBeNull()
  expect(report.checks.find(({ id }) => id === 'egress')).toMatchObject({
    status: 'unavailable',
    failure: { kind: 'http', status: 429 }
  })
  expect(report.checks.find(({ id }) => id === 'connectivity')).toMatchObject({
    status: 'ok',
    actual: 'HTTP 401'
  })
  expect(report.changes).toEqual([])
})
