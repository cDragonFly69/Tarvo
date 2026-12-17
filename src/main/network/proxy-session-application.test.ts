import { expect, test, vi } from 'vitest'

const mockState = vi.hoisted(() => ({
  captureEndpoint: undefined as string | undefined,
  managedEndpoint: undefined as string | undefined
}))

vi.mock('./managed/network-desktop', () => ({
  captureProxyEndpointForSession: async () => mockState.captureEndpoint,
  protectedProxyEndpoint: () => mockState.managedEndpoint
}))

import { sessionProxyUsesCapture } from './capture-session-coverage'
import type { ProxySession } from './electron-default-proxy-session'
import { getElectronProxyCredentialsForChallenge } from './electron-proxy-credentials'
import { resolveAndApplySessionProxy } from './proxy-session-application'
import { resolveProxyPolicyWithoutSession } from './proxy-policy-resolution'
import { serializeStructuredProxyConfig } from '../../shared/network/network-proxy'
import { getSessionProxyApplicationState } from './proxy-session-application-state'

function fakeSession(): { session: ProxySession; applied: unknown[] } {
  const applied: unknown[] = []
  return {
    applied,
    session: {
      resolveProxy: async () => 'DIRECT',
      setProxy: async (config) => {
        applied.push(config)
      },
      closeAllConnections: async () => {}
    }
  }
}

test('non-strict sessions use the capture proxy and register its local credentials', async () => {
  mockState.captureEndpoint = 'http://tavro-app:capture-local-secret@127.0.0.1:43111'
  mockState.managedEndpoint = undefined
  try {
    const { session, applied } = fakeSession()
    const result = await resolveAndApplySessionProxy(
      session,
      getSessionProxyApplicationState(session),
      { httpProxyUrl: 'http://upstream.invalid:8080', httpProxyBypassRules: '' },
      { managedSource: 'app' }
    )
    expect(result).toEqual({
      source: 'settings',
      proxyRules: 'http://127.0.0.1:43111',
      proxyBypassRules: '<local>'
    })
    expect(applied).toEqual([
      {
        mode: 'fixed_servers',
        proxyRules: 'http://127.0.0.1:43111',
        proxyBypassRules: '<local>'
      }
    ])
    expect(
      getElectronProxyCredentialsForChallenge(session, {
        isProxy: true,
        host: '127.0.0.1',
        port: 43111
      })
    ).toEqual({
      host: '127.0.0.1',
      port: 43111,
      username: 'tavro-app',
      password: 'capture-local-secret'
    })
  } finally {
    mockState.captureEndpoint = undefined
  }
})

test('strict protection keeps its managed endpoint, credentials and fail-closed loopback rule', async () => {
  mockState.captureEndpoint = 'http://tavro-app:other-secret@127.0.0.1:43111'
  mockState.managedEndpoint = 'http://tavro-app:strict-secret@127.0.0.1:43112'
  try {
    const { session, applied } = fakeSession()
    const result = await resolveAndApplySessionProxy(
      session,
      getSessionProxyApplicationState(session),
      { httpProxyUrl: '', httpProxyBypassRules: '' },
      { managedSource: 'app' }
    )
    expect(result).toEqual({
      source: 'settings',
      proxyRules: 'http://127.0.0.1:43112',
      proxyBypassRules: '<-loopback>'
    })
    expect(applied[0]).toMatchObject({
      proxyRules: 'http://127.0.0.1:43112',
      proxyBypassRules: '<-loopback>'
    })
    expect(
      getElectronProxyCredentialsForChallenge(session, {
        isProxy: true,
        host: '127.0.0.1',
        port: 43112
      })
    ).toMatchObject({ username: 'tavro-app', password: 'strict-secret' })
  } finally {
    mockState.captureEndpoint = undefined
    mockState.managedEndpoint = undefined
  }
})

test('webRequest observation stays enabled unless the applied session proxy is a capture endpoint', async () => {
  mockState.captureEndpoint = 'http://tavro-app:capture-secret@127.0.0.1:43111'
  mockState.managedEndpoint = undefined
  try {
    const { session } = fakeSession()
    const state = getSessionProxyApplicationState(session)
    await resolveAndApplySessionProxy(
      session,
      state,
      { httpProxyUrl: '', httpProxyBypassRules: '' },
      { managedSource: 'app' }
    )
    expect(sessionProxyUsesCapture(state, (value) => value.includes(':43111'))).toBe(true)

    mockState.captureEndpoint = undefined
    const fallback = fakeSession()
    const fallbackState = getSessionProxyApplicationState(fallback.session)
    await resolveAndApplySessionProxy(
      fallback.session,
      fallbackState,
      { httpProxyUrl: 'http://upstream.invalid:8080', httpProxyBypassRules: '' },
      { managedSource: 'app' }
    )
    expect(fallbackState.appliedResult?.proxyRules).toBe('http://upstream.invalid:8080')
    expect(sessionProxyUsesCapture(fallbackState, (value) => value.includes(':43111'))).toBe(false)
  } finally {
    mockState.captureEndpoint = undefined
    mockState.managedEndpoint = undefined
  }
})

test('structured proxy config applies per-protocol rules, bypass list and default credentials', async () => {
  const settings = {
    httpProxyConfig: serializeStructuredProxyConfig({
      version: 1,
      defaultServer: {
        protocol: 'http',
        host: 'proxy.corp.local',
        port: 8080,
        username: 'alice',
        password: 'secret'
      },
      overrides: { https: { protocol: 'socks5', host: '127.0.0.1', port: 1080 } },
      proxyDnsViaSocks: true
    }),
    httpProxyBypassRules: '127.0.0.1\n::1\nlocalhost'
  }
  const expectedRules =
    'http=http://proxy.corp.local:8080;https=socks5://127.0.0.1:1080;ftp=http://proxy.corp.local:8080'
  expect(resolveProxyPolicyWithoutSession(settings, {})).toEqual({
    source: 'settings',
    proxyRules: expectedRules,
    proxyBypassRules: '127.0.0.1;::1;localhost'
  })
  const { session, applied } = fakeSession()
  const result = await resolveAndApplySessionProxy(
    session,
    getSessionProxyApplicationState(session),
    settings,
    { managedSource: 'app' }
  )
  expect(result).toEqual({
    source: 'settings',
    proxyRules: expectedRules,
    proxyBypassRules: '127.0.0.1;::1;localhost'
  })
  expect(applied).toEqual([
    {
      mode: 'fixed_servers',
      proxyRules: expectedRules,
      proxyBypassRules: '127.0.0.1;::1;localhost'
    }
  ])
  expect(
    getElectronProxyCredentialsForChallenge(session, {
      isProxy: true,
      host: 'proxy.corp.local',
      port: 8080
    })
  ).toEqual({ host: 'proxy.corp.local', port: 8080, username: 'alice', password: 'secret' })
})

test('Electron proxy rules convert socks5h to socks5 while credentials stay registered', async () => {
  const settings = {
    httpProxyConfig: serializeStructuredProxyConfig({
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
    }),
    httpProxyBypassRules: ''
  }
  const { session, applied } = fakeSession()
  const result = await resolveAndApplySessionProxy(
    session,
    getSessionProxyApplicationState(session),
    settings,
    { managedSource: 'app' }
  )
  expect(result).toEqual({
    source: 'settings',
    proxyRules: 'socks5://127.0.0.1:1080'
  })
  expect(applied).toEqual([{ mode: 'fixed_servers', proxyRules: 'socks5://127.0.0.1:1080' }])
  expect(
    getElectronProxyCredentialsForChallenge(session, {
      isProxy: true,
      host: '127.0.0.1',
      port: 1080
    })
  ).toEqual({ host: '127.0.0.1', port: 1080, username: 'alice', password: 'secret' })
  expect(
    resolveProxyPolicyWithoutSession({}, { HTTPS_PROXY: 'socks5h://user:pass@127.0.0.1:1080' })
  ).toEqual({ source: 'env', proxyRules: 'socks5://127.0.0.1:1080' })
})
