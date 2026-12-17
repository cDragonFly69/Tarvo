import { describe, expect, it } from 'vitest'
import type { GlobalSettings } from '../../../shared/settings/global-settings-types'
import {
  buildStructuredProxyServerUrl,
  parseStructuredProxyConfig,
  resolveConfiguredProxySnapshot,
  serializeStructuredProxyConfig,
  validateStructuredProxyConfigInput,
  type StructuredProxyConfig
} from '../../../shared/network/network-proxy'
import { validateProxyCliInstallUrl } from '../../../shared/network/proxy-cli-install'
import { sanitizeNetworkSettings } from './network-settings-sanitization'

const config: StructuredProxyConfig = {
  version: 1,
  defaultServer: {
    protocol: 'socks5',
    host: '127.0.0.1',
    port: 7897,
    username: 'alice',
    password: 'p@ss:word'
  },
  overrides: { https: { protocol: 'http', host: 'proxy.corp.local', port: 8080 } },
  proxyDnsViaSocks: true
}

describe('sanitizeNetworkSettings structured proxy config', () => {
  it('validates structured config, derives the safe canonical URL and normalizes bypass rules', () => {
    const sanitized: Partial<GlobalSettings> = {}
    const serialized = serializeStructuredProxyConfig(config)
    sanitizeNetworkSettings(
      {
        httpProxyConfig: serialized,
        httpProxyUrl: 'http://stale.invalid:9',
        httpProxyBypassRules: '127.0.0.1\n::1\nlocalhost'
      },
      sanitized
    )
    const savedConfig = parseStructuredProxyConfig(sanitized.httpProxyConfig)
    expect(savedConfig).toEqual(config)
    expect(sanitized.httpProxyUrl).toBe(buildStructuredProxyServerUrl(config.defaultServer, true))
    expect(sanitized.httpProxyUrl).toBe('socks5h://alice:p%40ss%3Aword@127.0.0.1:7897')
    expect(validateProxyCliInstallUrl(sanitized.httpProxyUrl)).toMatchObject({ ok: true })
    expect(sanitized.httpProxyBypassRules).toBe('127.0.0.1;::1;localhost')
    expect(
      resolveConfiguredProxySnapshot({ ...sanitized, httpProxyConfig: serialized })
    ).toMatchObject({ status: 'configured', hasOverrides: true })
  })

  it('rejects invalid structured configs without echoing credentials in errors', () => {
    const invalid = JSON.stringify({
      ...config,
      defaultServer: { ...config.defaultServer, host: 'proxy.corp.local; touch /tmp/pwned' }
    })
    expect(() => sanitizeNetworkSettings({ httpProxyConfig: invalid }, {})).toThrow(
      'Proxy server host contains unsupported characters.'
    )
    try {
      sanitizeNetworkSettings({ httpProxyConfig: invalid }, {})
    } catch (error) {
      expect(error instanceof Error ? error.message : String(error)).not.toContain('p@ss')
      expect(error instanceof Error ? error.message : String(error)).not.toContain('alice')
    }
    expect(
      validateStructuredProxyConfigInput(
        JSON.stringify({
          ...config,
          defaultServer: { ...config.defaultServer, port: 0 }
        })
      )
    ).toMatchObject({ ok: false, code: 'invalidPort' })
    expect(() => sanitizeNetworkSettings({ httpProxyConfig: '{"version":1}' }, {})).toThrow()
  })

  it('clears structured config when a legacy URL write or explicit clear replaces it', () => {
    const sanitizedLegacy: Partial<GlobalSettings> = {}
    sanitizeNetworkSettings({ httpProxyUrl: 'http://proxy.corp.local:8080' }, sanitizedLegacy)
    expect(sanitizedLegacy.httpProxyUrl).toBe('http://proxy.corp.local:8080')
    expect(sanitizedLegacy.httpProxyConfig).toBe('')

    const sanitizedCleared: Partial<GlobalSettings> = {}
    sanitizeNetworkSettings({ httpProxyConfig: '' }, sanitizedCleared)
    expect(sanitizedCleared.httpProxyConfig).toBe('')
    expect(sanitizedCleared.httpProxyUrl).toBe('')
  })
})
