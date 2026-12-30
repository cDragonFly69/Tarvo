import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { hostBypassesNoProxy } from '../node-proxy-bypass-rules'
import * as nodeProxyFetchModule from '../node-proxy-fetch'
import { hostMatchesBypassRules } from './capture-route'
import { managedProxyEnvironment, proxyEndpointEnvironment } from './proxy-environment'
import { NetworkService } from './network-service'
import {
  defaultFetchExitSignals,
  defaultProbeExitLatencyMs
} from '../../security/network-monitor/network-egress-probe'
import { TavroShieldBlockedError } from '../../security/shield/shield-types'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('proxy anti-leak hardening', () => {
  it('injects all case variants and NODE_USE_ENV_PROXY=1 while scrubbing AI domains from NO_PROXY', () => {
    const endpoint = 'http://127.0.0.1:7890'
    const env = managedProxyEnvironment(
      {
        PATH: '/usr/bin',
        hTtPs_PrOxY: 'http://stale.invalid:1111',
        NO_PROXY: '*,anthropic.com,claude.ai,openai.com,googleapis.com,x.ai,github.com'
      },
      endpoint,
      'localhost,*,anthropic.com,.corp.internal'
    )
    expect(env).toMatchObject({
      HTTP_PROXY: endpoint,
      HTTPS_PROXY: endpoint,
      ALL_PROXY: endpoint,
      http_proxy: endpoint,
      https_proxy: endpoint,
      all_proxy: endpoint,
      NODE_USE_ENV_PROXY: '1',
      NO_PROXY: 'localhost,.corp.internal,127.0.0.1,::1',
      no_proxy: 'localhost,.corp.internal,127.0.0.1,::1'
    })
    expect(env).not.toHaveProperty('hTtPs_PrOxY')
    expect(proxyEndpointEnvironment(endpoint).NODE_USE_ENV_PROXY).toBe('1')
  })

  it('never bypasses AI provider domains in hostBypassesNoProxy or hostMatchesBypassRules', () => {
    const wildcardRules =
      '*,anthropic.com,*.anthropic.com,claude.ai,openai.com,chatgpt.com,googleapis.com,x.ai,github.com'
    for (const host of [
      'api.anthropic.com',
      'claude.ai',
      'api.openai.com',
      'chatgpt.com',
      'generativelanguage.googleapis.com',
      'api.x.ai',
      'api.github.com',
      'api.deepseek.com'
    ]) {
      expect(hostBypassesNoProxy(host, 443, wildcardRules)).toBe(false)
      expect(hostMatchesBypassRules(host, 443, wildcardRules)).toBe(false)
    }
    expect(hostBypassesNoProxy('localhost', 80, 'localhost')).toBe(true)
    expect(hostMatchesBypassRules('corp.internal', 443, '*.internal')).toBe(true)
  })

  it('enforces Fail-Closed immediately when strictProxy is enabled and never falls back to direct', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'tavro-fail-closed-'))
    const settingsPath = join(directory, 'managed-network-settings.json')
    const network = new NetworkService(settingsPath)
    try {
      const saved = await network.saveSettings({
        revision: 0,
        settings: {
          strictProxy: true,
          proxyUrl: 'http://127.0.0.1:1',
          blockedHosts: [],
          claudeProxy: { mode: 'proxy', url: 'http://127.0.0.1:1' }
        }
      })
      expect(saved.settings.strictProxy).toBe(true)
      expect(network.strictRoutingActive).toBe(true)
      expect(network.proxyFor('claude', 'api.anthropic.com')).toBe('http://127.0.0.1:1')
      expect(network.proxyFor('executor', 'api.openai.com')).toBe('http://127.0.0.1:1')
      expect(network.proxyFor('app', 'api.github.com')).toBe('http://127.0.0.1:1')
      expect(network.proxyFor('app', '127.0.0.1')).toBeUndefined()

      await network.close()
      expect(() => network.proxyFor('claude', 'api.anthropic.com')).toThrow(TavroShieldBlockedError)
      expect(() => network.proxyFor('executor', 'api.openai.com')).toThrow(TavroShieldBlockedError)
    } finally {
      await network.close()
      await rm(directory, { recursive: true, force: true })
    }
  })

  it('never falls back to direct fetch during egress/latency probe when strictProxy is enabled', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ query: '198.51.100.1', countryCode: 'CN' }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      })
    )
    const signals = await defaultFetchExitSignals([], { strictProxy: true })
    const latency = await defaultProbeExitLatencyMs([], { strictProxy: true })
    expect(signals).toBeNull()
    expect(latency).toBeNull()
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('never probes directly while a proxy is configured, even without strictProxy', async () => {
    const probe = vi
      .spyOn(nodeProxyFetchModule, 'nodeProxyFetch')
      .mockRejectedValue(new Error('proxy down'))
    const configured = { protocol: 'http', host: '127.0.0.1', port: 1, source: 'scutil' } as const
    expect(await defaultFetchExitSignals([configured])).toBeNull()
    expect(await defaultProbeExitLatencyMs([configured])).toBeNull()
    expect(probe.mock.calls.length).toBeGreaterThan(0)
    expect(probe.mock.calls.every(([, , env]) => env.HTTPS_PROXY === 'http://127.0.0.1:1')).toBe(
      true
    )
  })
})
