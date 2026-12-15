import { expect, test, vi } from 'vitest'

const mockState = vi.hoisted(() => ({
  endpoints: new Map<string, string>(),
  requestedChannels: [] as string[],
  claudeEndpoint: undefined as string | undefined,
  protectionActive: false,
  protectedEndpoint: undefined as string | undefined
}))

vi.mock('../network/managed/network-desktop', () => ({
  captureProxyEndpoint: (channel: string) => {
    mockState.requestedChannels.push(channel)
    return mockState.endpoints.get(channel)
  },
  isManagedNetworkProtectionActive: () => mockState.protectionActive,
  managedClaudeProxy: () =>
    mockState.claudeEndpoint ? { endpoint: mockState.claudeEndpoint, strict: true } : undefined,
  protectedProxyEndpoint: () => mockState.protectedEndpoint
}))

import type { ResolvedCcSwitchProvider } from './cc-switch-provider-types'
import { resolveBridgeNetworkDecision } from './cc-switch-bridge-network'

const http = {
  fetch: async () => new Response(),
  fetchClaude: async () => new Response(),
  proxySession: () => null
}

function provider(app: ResolvedCcSwitchProvider['app'], baseURL: string): ResolvedCcSwitchProvider {
  return {
    authentication: 'api',
    app,
    providerId: 'provider-fixture',
    name: 'fixture',
    baseURL,
    model: 'fixture-model',
    protocol: 'anthropic',
    key: 'fixture',
    bearer: true,
    identity: 'identity',
    endpointIdentity: 'endpoint',
    reasoningLevels: []
  }
}

test('claude provider with third-party baseURL keeps claude routing for the display label', () => {
  mockState.endpoints = new Map([
    ['claude-deepseek', 'http://tavro-claude:secret@127.0.0.1:44001'],
    ['deepseek', 'http://tavro-deepseek:secret@127.0.0.1:44002']
  ])
  mockState.requestedChannels = []
  mockState.claudeEndpoint = 'http://tavro-claude:secret@127.0.0.1:44000'
  mockState.protectionActive = false
  mockState.protectedEndpoint = undefined
  const decision = resolveBridgeNetworkDecision(
    provider('claude', 'https://api.deepseek.com/anthropic'),
    http
  )
  expect(mockState.requestedChannels).toEqual(['claude-deepseek'])
  expect(decision).toEqual({
    mode: 'native',
    proxyURL: 'http://tavro-claude:secret@127.0.0.1:44001',
    proxyBypass: 'localhost,127.0.0.1,::1'
  })
})

test('non-claude provider with anthropic baseURL never gets forced onto the claude strict route', () => {
  mockState.endpoints = new Map([
    ['claude', 'http://tavro-claude:secret@127.0.0.1:44003'],
    ['agent-claude', 'http://tavro-executor:secret@127.0.0.1:44004']
  ])
  mockState.requestedChannels = []
  mockState.claudeEndpoint = 'http://tavro-claude:secret@127.0.0.1:44003'
  mockState.protectionActive = true
  mockState.protectedEndpoint = 'http://tavro-app:secret@127.0.0.1:44005'
  const decision = resolveBridgeNetworkDecision(
    provider('codex', 'https://api.anthropic.com/v1'),
    http
  )
  expect(mockState.requestedChannels).toEqual(['agent-claude'])
  expect(decision).toEqual({
    mode: 'native',
    proxyURL: 'http://tavro-executor:secret@127.0.0.1:44004',
    proxyBypass: 'localhost,127.0.0.1,::1'
  })
})
