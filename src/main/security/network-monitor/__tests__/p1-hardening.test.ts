import { afterEach, describe, expect, it, vi } from 'vitest'
import { parseLocalControllerConfig, unquoteYamlValue } from '../proxy-controller-protocol'

const nodeProxyFetchMock = vi.fn()
const disconnectClaudeConnectionsMock = vi.fn(() => 1)
const pinNodeDetailedMock = vi.fn()
const ipcHandleHandlers = new Map<string, (...args: unknown[]) => unknown>()
const installNetworkLifecycleGuardMock = vi.fn((..._args: unknown[]) => vi.fn())

vi.mock('electron', () => ({
  app: {
    getPath: vi.fn(() => '/tmp'),
    commandLine: { appendSwitch: vi.fn() },
    on: vi.fn(),
    once: vi.fn(),
    isReady: vi.fn(() => false),
    whenReady: vi.fn(() => Promise.resolve())
  },
  powerMonitor: {
    on: vi.fn(),
    off: vi.fn()
  },
  ipcMain: {
    handle: vi.fn((channel: string, handler: (...args: unknown[]) => unknown) => {
      ipcHandleHandlers.set(channel, handler)
    }),
    on: vi.fn()
  }
}))

vi.mock('../../../network/node-proxy-fetch', () => ({
  nodeProxyFetch: (...args: unknown[]) => nodeProxyFetchMock(...args)
}))

vi.mock('../../../network/managed/network-lifecycle-guard', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  return {
    ...actual,
    installNetworkLifecycleGuard: (...args: unknown[]) => installNetworkLifecycleGuardMock(...args)
  }
})

vi.mock('../proxy-controller-client', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  return {
    ...actual,
    getProxyControllerClient: () => ({
      getState: vi.fn(),
      pinNode: vi.fn(),
      pinNodeDetailed: (...args: unknown[]) => pinNodeDetailedMock(...args)
    })
  }
})

vi.mock('../../../network/managed/network-desktop', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  return {
    ...actual,
    getManagedNetworkIfConfigured: () => ({
      disconnectClaudeConnections: disconnectClaudeConnectionsMock
    })
  }
})

import { defaultFetchExitSignals, defaultProbeExitLatencyMs } from '../network-egress-probe'
import {
  parsePinProxyNodeRequest,
  registerNetworkMonitorHandlers,
  resetNetworkMonitorForTests
} from '../../../ipc/network-monitor'
import {
  configureManagedNetworkDesktop,
  setManagedNetworkPowerMonitor
} from '../../../network/managed/network-desktop'
import { app, powerMonitor } from 'electron'
import type { App } from 'electron'

afterEach(() => {
  nodeProxyFetchMock.mockReset()
  disconnectClaudeConnectionsMock.mockClear()
  pinNodeDetailedMock.mockReset()
  installNetworkLifecycleGuardMock.mockClear()
  resetNetworkMonitorForTests()
  vi.restoreAllMocks()
})

describe('P1 hardening (4 P2 fixes)', () => {
  it('unquoteYamlValue preserves inline # inside quoted secrets while stripping comments on unquoted values', () => {
    expect(unquoteYamlValue('"my #secret"')).toBe('my #secret')
    expect(unquoteYamlValue('"my #secret" # trailing comment')).toBe('my #secret')
    expect(unquoteYamlValue("'my #secret'")).toBe('my #secret')
    expect(unquoteYamlValue("'my #secret' # trailing")).toBe('my #secret')
    expect(unquoteYamlValue('plain-secret # inline comment')).toBe('plain-secret')

    const parsed = parseLocalControllerConfig(
      '/tmp/config.yaml',
      'external-controller: 127.0.0.1:9090\nsecret: "token #with-hash" # comment\n'
    )
    expect(parsed).toEqual({
      url: 'http://127.0.0.1:9090',
      secret: 'token #with-hash'
    })
  })

  it('routes direct egress and latency probes (proxyUrl === null) through nodeProxyFetch with family: 4', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    nodeProxyFetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        ip: '203.0.113.10',
        location: { country_code: 'US', country: 'United States' },
        asn: { country: 'US' }
      })
    })

    const signals = await defaultFetchExitSignals([], { strictProxy: false })
    expect(signals?.ip).toBe('203.0.113.10')
    expect(nodeProxyFetchMock).toHaveBeenCalledWith(
      expect.any(String),
      expect.any(Object),
      {},
      { family: 4 }
    )

    nodeProxyFetchMock.mockResolvedValueOnce({
      ok: true,
      status: 204
    })
    const latency = await defaultProbeExitLatencyMs([], { strictProxy: false })
    expect(latency).toBeTypeOf('number')
    expect(nodeProxyFetchMock).toHaveBeenLastCalledWith(
      expect.any(String),
      expect.objectContaining({ method: 'HEAD' }),
      {},
      { family: 4 }
    )
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('validates pinProxyNode request at runtime and only disconnects Claude when node actually changed', async () => {
    expect(parsePinProxyNodeRequest(undefined)).toBeUndefined()
    expect(parsePinProxyNodeRequest({ node: 'US-01', groupName: 'PROXY', restore: false })).toEqual(
      { node: 'US-01', groupName: 'PROXY', restore: false }
    )
    expect(() => parsePinProxyNodeRequest(null)).toThrow(TypeError)
    expect(() => parsePinProxyNodeRequest([])).toThrow(TypeError)
    expect(() => parsePinProxyNodeRequest('US-01')).toThrow(TypeError)
    expect(() => parsePinProxyNodeRequest(new Date())).toThrow(TypeError)
    expect(() => parsePinProxyNodeRequest({ node: 123 })).toThrow(TypeError)
    expect(() => parsePinProxyNodeRequest({ groupName: true })).toThrow(TypeError)
    expect(() => parsePinProxyNodeRequest({ restore: 'yes' })).toThrow(TypeError)

    registerNetworkMonitorHandlers()
    const handler = ipcHandleHandlers.get('networkMonitor:pinProxyNode')
    expect(handler).toBeTypeOf('function')

    // No-op pin (changed: false) must NOT disconnect Claude connections
    pinNodeDetailedMock.mockResolvedValueOnce({
      state: { available: true, groupName: 'PROXY', selectedOption: 'US-01', pinned: true },
      changed: false
    })
    await handler?.({}, { node: 'US-01' })
    expect(disconnectClaudeConnectionsMock).not.toHaveBeenCalled()

    // Actual switch (changed: true) MUST disconnect Claude connections
    pinNodeDetailedMock.mockResolvedValueOnce({
      state: { available: true, groupName: 'PROXY', selectedOption: 'US-02', pinned: true },
      changed: true
    })
    await handler?.({}, { node: 'US-02' })
    expect(disconnectClaudeConnectionsMock).toHaveBeenCalledWith('PROXY_NODE_PINNED')
  })

  it('aborts powerMonitor lifecycle guard attachment if will-quit fires before app.whenReady resolves', async () => {
    const lifecycleHolder: { resolveReady?: () => void; willQuit?: () => void } = {}

    vi.mocked(app.isReady).mockReturnValue(false)
    vi.mocked(app.whenReady).mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          lifecycleHolder.resolveReady = resolve
        })
    )
    vi.mocked(app.once).mockImplementation(((event: string, listener: () => void) => {
      if (event === 'will-quit') {
        lifecycleHolder.willQuit = listener
      }
      return app
    }) as typeof app.once)

    setManagedNetworkPowerMonitor(powerMonitor)
    configureManagedNetworkDesktop(app as unknown as App, '/tmp')
    // App quits before whenReady resolves
    lifecycleHolder.willQuit?.()
    lifecycleHolder.resolveReady?.()
    await new Promise((resolve) => setTimeout(resolve, 20))

    expect(installNetworkLifecycleGuardMock).not.toHaveBeenCalled()
  })
})
