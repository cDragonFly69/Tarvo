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
