import { expect, it } from 'vitest'
import { decideBridgeNetwork, normalizeBridgeProxyBypassForRust } from './cc-switch-bridge-network'

const httpsProvider = { app: 'codex' as const, baseURL: 'https://model.synthetic.invalid/v1' }

it('uses configured proxy settings with credentials and normalized bypass rules', () => {
  expect(
    decideBridgeNetwork({
      provider: httpsProvider,
      env: {},
      settings: {
        httpProxyUrl: 'http://user:pass@proxy.synthetic.invalid:8080',
        httpProxyBypassRules: 'localhost; .corp.internal; *.example.com'
      },
      platform: 'linux'
    })
  ).toEqual({
    mode: 'native',
    proxyURL: 'http://user:pass@proxy.synthetic.invalid:8080',
    proxyBypass: 'localhost,.corp.internal,.example.com,127.0.0.1,::1'
  })
})

it('uses environment proxy settings and appends implicit loopback bypass', () => {
  expect(
    decideBridgeNetwork({
      provider: httpsProvider,
      env: {
        HTTPS_PROXY: 'http://127.0.0.1:7890',
        NO_PROXY: 'localhost,internal.corp'
      },
      settings: null,
      platform: 'linux'
    })
  ).toEqual({
    mode: 'native',
    proxyURL: 'http://127.0.0.1:7890',
    proxyBypass: 'localhost,internal.corp,127.0.0.1,::1'
  })
})

it('delegates to the host adapter when proxy rules require Electron semantics', () => {
  expect(
    decideBridgeNetwork({
      provider: httpsProvider,
      env: {},
      settings: {
        httpProxyUrl: 'http://proxy.synthetic.invalid:8080',
        httpProxyBypassRules: '<-loopback>'
      },
      platform: 'linux'
    })
  ).toEqual({ mode: 'delegate' })
  expect(
    decideBridgeNetwork({
      provider: httpsProvider,
      env: { HTTPS_PROXY: 'http://proxy.synthetic.invalid:8080', NO_PROXY: '127.*' },
      settings: null,
      platform: 'linux'
    })
  ).toEqual({ mode: 'delegate' })
  expect(
    decideBridgeNetwork({
      provider: httpsProvider,
      env: {},
      settings: { httpProxyUrl: 'not-a-proxy-url' },
      platform: 'linux'
    })
  ).toEqual({ mode: 'delegate' })
  expect(
    decideBridgeNetwork({
      provider: httpsProvider,
      env: {},
      settings: null,
      platform: 'linux',
      managedProtectionActive: true
    })
  ).toEqual({ mode: 'delegate' })
})

it('routes managed proxies natively through their protected loopback listeners', () => {
  expect(
    decideBridgeNetwork({
      provider: httpsProvider,
      env: {},
      settings: null,
      platform: 'linux',
      managedClaudeEndpoint: 'http://127.0.0.1:4100'
    })
  ).toEqual({ mode: 'native', proxyURL: 'http://127.0.0.1:4100' })
  expect(
    decideBridgeNetwork({
      provider: httpsProvider,
      env: {},
      settings: null,
      platform: 'linux',
      managedProtectionActive: true,
      managedProtectedEndpoint: 'http://127.0.0.1:4101'
    })
  ).toEqual({ mode: 'native', proxyURL: 'http://127.0.0.1:4101' })
})

it('maps macOS system proxies by target scheme and delegates unsupported policies', () => {
  const system = {
    kind: 'environment' as const,
    env: {
      HTTP_PROXY: 'http://sys-http.synthetic.invalid:1111',
      HTTPS_PROXY: 'http://sys-https.synthetic.invalid:2222',
      NO_PROXY: 'localhost'
    },
    omittedBypassRules: 0
  }
  expect(
    decideBridgeNetwork({
      provider: httpsProvider,
      env: {},
      settings: null,
      platform: 'darwin',
      readMacosSystemProxy: () => system
    })
  ).toEqual({
    mode: 'native',
    proxyURL: 'http://sys-https.synthetic.invalid:2222',
    proxyBypass: 'localhost,127.0.0.1,::1'
  })
  expect(
    decideBridgeNetwork({
      provider: { app: 'codex', baseURL: 'http://model.synthetic.invalid/v1' },
      env: {},
      settings: null,
      platform: 'darwin',
      readMacosSystemProxy: () => system
    })
  ).toEqual({
    mode: 'native',
    proxyURL: 'http://sys-http.synthetic.invalid:1111',
    proxyBypass: 'localhost,127.0.0.1,::1'
  })
  expect(
    decideBridgeNetwork({
      provider: httpsProvider,
      env: {},
      settings: null,
      platform: 'darwin',
      readMacosSystemProxy: () => ({ kind: 'unsupported', reason: 'pac' })
    })
  ).toEqual({ mode: 'delegate' })
  expect(
    decideBridgeNetwork({
      provider: httpsProvider,
      env: {},
      settings: null,
      platform: 'darwin',
      readMacosSystemProxy: () => ({ ...system, omittedBypassRules: 1 })
    })
  ).toEqual({ mode: 'delegate' })
  expect(
    decideBridgeNetwork({
      provider: httpsProvider,
      env: {},
      settings: null,
      platform: 'darwin',
      readMacosSystemProxy: () => ({ kind: 'none' })
    })
  ).toEqual({ mode: 'native' })
})

it('normalizes representable bypass rules and rejects Electron-only ones', () => {
  expect(normalizeBridgeProxyBypassForRust('*.example.com, 10.0.0.0/8')).toBe(
    '.example.com,10.0.0.0/8,localhost,127.0.0.1,::1'
  )
  expect(normalizeBridgeProxyBypassForRust('<local>')).toBeNull()
  expect(normalizeBridgeProxyBypassForRust('127.*')).toBeNull()
})
