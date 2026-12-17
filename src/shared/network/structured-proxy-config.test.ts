import { describe, expect, it } from 'vitest'
import {
  DEFAULT_PROXY_BYPASS_HOSTS,
  DEFAULT_PROXY_BYPASS_RULES,
  buildConfiguredProxyEnv,
  buildStructuredElectronProxyRules,
  buildStructuredProxyServerUrl,
  buildStructuredProxyUrls,
  formatProxyBypassText,
  migrateLegacyProxyConfig,
  normalizeStructuredProxyHost,
  parseStructuredProxyConfig,
  parseStructuredProxyPort,
  redactStructuredProxyConfig,
  resolveConfiguredProxySnapshot,
  resolveStructuredProxyConfig,
  serializeStructuredProxyConfig,
  validateStructuredProxyConfigInput,
  type StructuredProxyConfig
} from './network-proxy'
import { resolveCliInstallProxyUrl, validateProxyCliInstallUrl } from './proxy-cli-install'

const structuredConfig: StructuredProxyConfig = {
  version: 1,
  defaultServer: {
    protocol: 'http',
    host: 'proxy.corp.local',
    port: 8080,
    username: 'alice',
    password: "p@ss:'(!)"
  },
  overrides: {
    https: { protocol: 'socks5', host: '127.0.0.1', port: 1080 }
  },
  proxyDnsViaSocks: true
}

describe('structured proxy validation', () => {
  it('accepts valid hosts, bracketed IPv6, ports and protocols', () => {
    expect(normalizeStructuredProxyHost('  Proxy.Corp.Local  ')).toEqual({
      ok: true,
      value: 'proxy.corp.local'
    })
    expect(normalizeStructuredProxyHost('[::1]')).toEqual({ ok: true, value: '::1' })
    expect(parseStructuredProxyPort('7897')).toEqual({ ok: true, value: 7897 })
    expect(parseStructuredProxyPort(65535)).toEqual({ ok: true, value: 65535 })
  })

  it('rejects blank hosts, whitespace, control characters, shell metacharacters and bad ports', () => {
    for (const host of [
      '',
      '   ',
      'proxy host',
      'proxy\nhost',
      'proxy\tcorp',
      'proxy.corp.local; rm -rf /',
      'proxy.corp.local$(id)',
      'proxy.corp.local`id`',
      'proxy.corp.local|sh',
      'proxy.corp.local:8080',
      'not/a/host',
      'http://proxy.corp.local'
    ]) {
      expect(normalizeStructuredProxyHost(host), host).toMatchObject({ ok: false })
    }
    for (const port of ['', '0', '65536', '-1', '80.5', 'abc', '1e3', 0, 70000]) {
      expect(parseStructuredProxyPort(port), String(port)).toMatchObject({ ok: false })
    }
  })

  it('normalizes valid config JSON and rejects invalid payloads without leaking credentials', () => {
    const serialized = serializeStructuredProxyConfig(structuredConfig)
    expect(parseStructuredProxyConfig(serialized)).toEqual(structuredConfig)
    expect(validateStructuredProxyConfigInput(serialized)).toEqual({
      ok: true,
      value: structuredConfig
    })
    expect(validateStructuredProxyConfigInput('   ')).toEqual({ ok: true, value: null })
    expect(validateStructuredProxyConfigInput('{bad json')).toMatchObject({
      ok: false,
      code: 'invalidConfig'
    })
    const invalid = validateStructuredProxyConfigInput(
      JSON.stringify({
        ...structuredConfig,
        defaultServer: { ...structuredConfig.defaultServer, host: 'proxy;reboot' }
      })
    )
    expect(invalid).toMatchObject({ ok: false, code: 'invalidHost' })
    expect(JSON.stringify(invalid)).not.toContain(structuredConfig.defaultServer.password)
    expect(
      validateStructuredProxyConfigInput(
        JSON.stringify({
          ...structuredConfig,
          defaultServer: { ...structuredConfig.defaultServer, password: 'bad\nsecret' }
        })
      )
    ).toMatchObject({ ok: false, code: 'invalidCredentials' })
  })
})

describe('legacy proxy migration and structured assembly', () => {
  it('splits legacy single proxy URLs into protocol, host, port and decoded credentials', () => {
    expect(migrateLegacyProxyConfig('http://alice:s3cr%40t@proxy.corp.local:8080/ignored')).toEqual(
      {
        version: 1,
        defaultServer: {
          protocol: 'http',
          host: 'proxy.corp.local',
          port: 8080,
          username: 'alice',
          password: 's3cr@t'
        },
        overrides: {},
        proxyDnsViaSocks: false
      }
    )
    expect(migrateLegacyProxyConfig('socks5h://user:pass@[::1]:1080')).toEqual({
      version: 1,
      defaultServer: {
        protocol: 'socks5',
        host: '::1',
        port: 1080,
        username: 'user',
        password: 'pass'
      },
      overrides: {},
      proxyDnsViaSocks: true
    })
    expect(migrateLegacyProxyConfig('10.10.1.5:3128')).toMatchObject({
      defaultServer: { protocol: 'http', host: '10.10.1.5', port: 3128 }
    })
    expect(migrateLegacyProxyConfig('socks4://proxy.corp.local:1080')).toMatchObject({
      defaultServer: { protocol: 'socks4', host: 'proxy.corp.local', port: 1080 }
    })
    expect(migrateLegacyProxyConfig('not a proxy')).toBeNull()
  })

  it('resolves legacy URL settings until a structured profile is saved', () => {
    expect(
      resolveStructuredProxyConfig({ httpProxyUrl: 'http://proxy.corp.local:8080' })
    ).toMatchObject({
      defaultServer: { protocol: 'http', host: 'proxy.corp.local', port: 8080 }
    })
    expect(
      resolveStructuredProxyConfig({
        httpProxyConfig: serializeStructuredProxyConfig(structuredConfig),
        httpProxyUrl: 'http://stale.invalid:1'
      })
    ).toEqual(structuredConfig)
  })

  it('assembles safe credentialed URLs, SOCKS5h remote DNS and per-protocol overrides', () => {
    expect(buildStructuredProxyServerUrl(structuredConfig.defaultServer, false)).toBe(
      'http://alice:p%40ss%3A%27%28%21%29@proxy.corp.local:8080'
    )
    expect(
      buildStructuredProxyServerUrl(
        { protocol: 'socks5', host: '::1', port: 1080, username: 'u', password: '' },
        true
      )
    ).toBe('socks5h://u@[::1]:1080')
    const urls = buildStructuredProxyUrls(structuredConfig)
    expect(urls.defaultUrl).toBe('http://alice:p%40ss%3A%27%28%21%29@proxy.corp.local:8080')
    expect(urls.httpUrl).toBe(urls.defaultUrl)
    expect(urls.httpsUrl).toBe('socks5h://127.0.0.1:1080')
    expect(urls.ftpUrl).toBe(urls.defaultUrl)
    expect(buildStructuredElectronProxyRules(structuredConfig)).toBe(
      'http=http://proxy.corp.local:8080;https=socks5://127.0.0.1:1080;ftp=http://proxy.corp.local:8080'
    )
    const cliUrl = resolveCliInstallProxyUrl({
      httpProxyConfig: serializeStructuredProxyConfig(structuredConfig)
    })
    expect(cliUrl).toEqual({
      ok: true,
      value: 'http://alice:p%40ss%3A%27%28%21%29@proxy.corp.local:8080'
    })
    if (cliUrl.ok) {
      expect(validateProxyCliInstallUrl(cliUrl.value).ok).toBe(true)
    }
  })

  it('generates standard NO_PROXY, Electron bypass rules and per-scheme child env', () => {
    const settings = {
      httpProxyConfig: serializeStructuredProxyConfig(structuredConfig),
      httpProxyBypassRules: `${DEFAULT_PROXY_BYPASS_HOSTS.join('\n')}\n*.corp.local`
    }
    expect(buildConfiguredProxyEnv(settings)).toMatchObject({
      HTTP_PROXY: 'http://alice:p%40ss%3A%27%28%21%29@proxy.corp.local:8080',
      HTTPS_PROXY: 'socks5h://127.0.0.1:1080',
      ALL_PROXY: 'http://alice:p%40ss%3A%27%28%21%29@proxy.corp.local:8080',
      http_proxy: 'http://alice:p%40ss%3A%27%28%21%29@proxy.corp.local:8080',
      https_proxy: 'socks5h://127.0.0.1:1080',
      all_proxy: 'http://alice:p%40ss%3A%27%28%21%29@proxy.corp.local:8080',
      NO_PROXY: '127.0.0.1,::1,localhost,*.corp.local',
      no_proxy: '127.0.0.1,::1,localhost,*.corp.local'
    })
    expect(
      resolveConfiguredProxySnapshot({
        ...settings,
        httpProxyBypassRules: '127.0.0.1\n::1\nlocalhost'
      })
    ).toEqual({
      status: 'configured',
      defaultUrl: 'http://alice:p%40ss%3A%27%28%21%29@proxy.corp.local:8080',
      proxyRules:
        'http=http://proxy.corp.local:8080;https=socks5://127.0.0.1:1080;ftp=http://proxy.corp.local:8080',
      bypassRules: DEFAULT_PROXY_BYPASS_RULES,
      hasOverrides: true
    })
    expect(resolveConfiguredProxySnapshot({ httpProxyConfig: '{broken' })).toEqual({
      status: 'invalid'
    })
    expect(resolveConfiguredProxySnapshot({ httpProxyUrl: '' })).toEqual({ status: 'disabled' })
    expect(formatProxyBypassText('localhost, 127.0.0.1;\n::1')).toBe('localhost\n127.0.0.1\n::1')
  })

  it('normalizes socks5h to socks5 for Electron rules while keeping socks5h in child env', () => {
    const socks5Config: StructuredProxyConfig = {
      version: 1,
      defaultServer: {
        protocol: 'socks5',
        host: '127.0.0.1',
        port: 1080,
        username: 'alice',
        password: 'secret'
      },
      overrides: {},
      proxyDnsViaSocks: true
    }
    const settings = {
      httpProxyConfig: serializeStructuredProxyConfig(socks5Config),
      httpProxyBypassRules: '127.0.0.1;::1;localhost'
    }
    expect(resolveConfiguredProxySnapshot(settings)).toEqual({
      status: 'configured',
      defaultUrl: 'socks5h://alice:secret@127.0.0.1:1080',
      proxyRules: 'socks5://alice:secret@127.0.0.1:1080',
      bypassRules: '127.0.0.1;::1;localhost',
      hasOverrides: false
    })
    expect(buildConfiguredProxyEnv(settings)).toMatchObject({
      HTTP_PROXY: 'socks5h://alice:secret@127.0.0.1:1080',
      HTTPS_PROXY: 'socks5h://alice:secret@127.0.0.1:1080',
      ALL_PROXY: 'socks5h://alice:secret@127.0.0.1:1080'
    })
    expect(
      resolveConfiguredProxySnapshot({ httpProxyUrl: 'socks5h://user:pass@127.0.0.1:1080' })
    ).toMatchObject({
      status: 'configured',
      defaultUrl: 'socks5h://user:pass@127.0.0.1:1080',
      proxyRules: 'socks5://user:pass@127.0.0.1:1080'
    })
  })

  it('redacts structured credentials for diagnostics', () => {
    const redacted = redactStructuredProxyConfig(structuredConfig)
    expect(redacted.defaultServer).toEqual({
      ...structuredConfig.defaultServer,
      username: '***',
      password: '***'
    })
    expect(redacted.overrides).toEqual(structuredConfig.overrides)
    expect(JSON.stringify(redacted)).not.toContain(structuredConfig.defaultServer.password)
  })
})
