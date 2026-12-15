import { expect, test, vi } from 'vitest'

const mockState = vi.hoisted(() => ({
  captureEndpoint: undefined as string | undefined,
  managedEndpoint: undefined as string | undefined
}))

vi.mock('./managed/network-desktop', () => ({
  captureProxyEndpointForSession: async () => mockState.captureEndpoint,
  protectedProxyEndpoint: () => mockState.managedEndpoint
}))

import type { ProxySession } from './electron-default-proxy-session'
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

test('non-strict sessions use the capture proxy so every outbound request is recorded', async () => {
  mockState.captureEndpoint = 'http://127.0.0.1:43111'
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
  } finally {
    mockState.captureEndpoint = undefined
  }
})

test('strict protection keeps its managed endpoint and fail-closed loopback rule', async () => {
  mockState.captureEndpoint = 'http://127.0.0.1:43111'
  mockState.managedEndpoint = 'http://127.0.0.1:43112'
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
  } finally {
    mockState.captureEndpoint = undefined
    mockState.managedEndpoint = undefined
  }
})
