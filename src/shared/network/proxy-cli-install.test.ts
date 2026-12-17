import { describe, expect, it } from 'vitest'
import {
  CLI_INSTALL_PROXY_ENV_KEYS,
  redactProxyCliInstallText,
  redactProxyCliInstallUrl,
  resolveCliInstallProxyEnvironment,
  validateProxyCliInstallUrl
} from './proxy-cli-install'

describe('proxy CLI install URL validation and redaction', () => {
  it('accepts http, https, socks5, socks5h and bare host:port proxy addresses', () => {
    expect(validateProxyCliInstallUrl('http://proxy.corp.local:8080')).toEqual({
      ok: true,
      value: 'http://proxy.corp.local:8080'
    })
    expect(validateProxyCliInstallUrl('https://proxy.corp.local:8443')).toEqual({
      ok: true,
      value: 'https://proxy.corp.local:8443'
    })
    expect(validateProxyCliInstallUrl('socks5://127.0.0.1:1080')).toEqual({
      ok: true,
      value: 'socks5://127.0.0.1:1080'
    })
    expect(validateProxyCliInstallUrl('socks5h://user:p%40ss@127.0.0.1:1080')).toEqual({
      ok: true,
      value: 'socks5h://user:p%40ss@127.0.0.1:1080'
    })
    expect(validateProxyCliInstallUrl('10.0.0.5:3128')).toEqual({
      ok: true,
      value: 'http://10.0.0.5:3128'
    })
    expect(validateProxyCliInstallUrl('   ')).toEqual({ ok: true, value: '' })
  })

  it('rejects unsupported protocols and command-injection characters', () => {
    expect(validateProxyCliInstallUrl('socks4://127.0.0.1:1080')).toMatchObject({
      ok: false,
      code: 'unsupportedProtocol'
    })
    expect(validateProxyCliInstallUrl('socks://127.0.0.1:1080')).toMatchObject({
      ok: false,
      code: 'unsupportedProtocol'
    })
    expect(validateProxyCliInstallUrl('ftp://proxy.corp.local:21')).toMatchObject({
      ok: false,
      code: 'unsupportedProtocol'
    })
    for (const value of [
      'http://proxy.corp.local:8080; touch /tmp/pwned',
      'http://proxy.corp.local:8080 && echo pwned',
      'http://proxy.corp.local:8080 | sh',
      'http://proxy.corp.local:8080$(id)',
      'http://proxy.corp.local:8080`id`',
      'http://proxy.corp.local:8080\nX-Evil: 1',
      'http://proxy.corp.local:8080 "quoted"',
      'http://proxy.corp.local:0',
      'not a proxy'
    ]) {
      expect(validateProxyCliInstallUrl(value), value).toMatchObject({ ok: false })
    }
  })

  it('masks proxy credentials in UI labels and error text', () => {
    expect(redactProxyCliInstallUrl('http://alice:secret@proxy.corp.local:8080')).toBe(
      'http://***:***@proxy.corp.local:8080'
    )
    expect(redactProxyCliInstallUrl('socks5://127.0.0.1:1080')).toBe('socks5://127.0.0.1:1080')
    const raw = 'http://alice:s3cr%40t@proxy.corp.local:8080'
    const redacted = redactProxyCliInstallText(
      `connect ECONNREFUSED ${raw} while using s3cr%40t and s3cr@t`,
      raw
    )
    expect(redacted).not.toContain('alice')
    expect(redacted).not.toContain('s3cr')
    expect(redacted).not.toContain('secret')
  })
})

describe('proxy CLI install child environment', () => {
  it('injects standard proxy and npm variables when a configured proxy is enabled', () => {
    const resolved = resolveCliInstallProxyEnvironment(
      {
        httpProxyUrl: 'socks5h://alice:secret@127.0.0.1:1080',
        httpProxyBypassRules: 'localhost;*.corp.local'
      },
      { PATH: '/usr/bin', HTTP_PROXY: 'http://inherited:1' }
    )
    expect(resolved.ok).toBe(true)
    if (!resolved.ok) {
      return
    }
    expect(resolved.viaProxy).toBe(true)
    expect(resolved.proxyLabel).toBe('socks5h://***:***@127.0.0.1:1080')
    expect(resolved.env.PATH).toBe('/usr/bin')
    for (const key of CLI_INSTALL_PROXY_ENV_KEYS) {
      expect(resolved.env[key]).toBe('socks5h://alice:secret@127.0.0.1:1080')
    }
    expect(resolved.env.NO_PROXY).toBe('localhost,*.corp.local')
    expect(resolved.env.no_proxy).toBe('localhost,*.corp.local')
  })

  it('leaves the inherited environment untouched when no configured proxy is set', () => {
    const resolved = resolveCliInstallProxyEnvironment(
      { httpProxyUrl: '' },
      { PATH: '/usr/bin', HTTP_PROXY: 'http://inherited:8080' }
    )
    expect(resolved).toEqual({
      ok: true,
      env: { PATH: '/usr/bin', HTTP_PROXY: 'http://inherited:8080' },
      viaProxy: false,
      proxyUrl: null,
      proxyLabel: null
    })
  })

  it('reports invalid configured proxy URLs without echoing credentials', () => {
    const resolved = resolveCliInstallProxyEnvironment(
      { httpProxyUrl: 'socks4://alice:secret@proxy:1080' },
      { PATH: '/usr/bin' }
    )
    expect(resolved).toMatchObject({ ok: false, code: 'unsupportedProtocol' })
    expect(JSON.stringify(resolved)).not.toContain('secret')
  })
})
