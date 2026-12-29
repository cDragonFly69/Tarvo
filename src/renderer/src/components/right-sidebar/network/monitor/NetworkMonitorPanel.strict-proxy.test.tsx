// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ManagedNetworkStatus } from '../../../../../../shared/network/managed-network'
import type {
  NetworkMonitorApi,
  NetworkMonitorSnapshot
} from '../../../../../../shared/security/network-monitor-types'
import { NetworkMonitorPanel } from './NetworkMonitorPanel'
import type { ManagedNetworkBridge } from './NetworkStrictProxyBridge'

const SNAPSHOT: NetworkMonitorSnapshot = {
  proxyClientName: 'FlClash',
  egress: {
    ip: '91.245.92.38',
    countryName: '美国',
    countryCode: 'US',
    ipTypeLabel: '原生住宅',
    grade: 'A'
  },
  totals: { blocked: 0, direct: 0 },
  agents: [],
  recentConnections: [],
  updatedAt: 2
}

const monitorApi: NetworkMonitorApi = {
  getNetworkMonitorSnapshot: vi.fn(async () => SNAPSHOT),
  refreshNetworkEgress: vi.fn(async () => SNAPSHOT),
  setNetworkMonitorActive: vi.fn(),
  onNetworkMonitorUpdate: vi.fn(() => vi.fn())
}

function createFakeManagedNetworkBridge(initial: ManagedNetworkStatus): ManagedNetworkBridge & {
  savedStates: ManagedNetworkStatus[]
} {
  let state = structuredClone(initial)
  const savedStates: ManagedNetworkStatus[] = []
  return {
    savedStates,
    get: vi.fn(async () => structuredClone(state)),
    save: vi.fn(async (input) => {
      state = {
        settings: structuredClone(input.settings),
        revision: input.revision + 1,
        protectionActive: state.protectionActive
      }
      savedStates.push(structuredClone(state))
      return structuredClone(state)
    }),
    probeProxy: vi.fn(async () => ({
      source: 'system' as const,
      endpoint: 'http://127.0.0.1:7890',
      reachable: true,
      latencyMs: 12,
      detectedCandidate: { source: 'system' as const, endpoint: 'http://127.0.0.1:7890' }
    }))
  }
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('NetworkMonitorPanel strict proxy settings drawer', () => {
  it('toggles strict proxy lock ON with auto-detected proxy, persists state, and toggles OFF without jargon', async () => {
    const bridge = createFakeManagedNetworkBridge({
      revision: 0,
      protectionActive: false,
      settings: {
        strictProxy: false,
        proxyUrl: '',
        blockedHosts: [],
        claudeProxy: { mode: 'auto', url: '' },
        claudeProcessGuard: true,
        claudeTelemetryBlock: true,
        claudeIpLockPolicy: 'strict-ip',
        claudeDnsConsistencyGuard: true,
        claudeDatacenterIpBlock: false,
        claudeAccountProxies: {}
      }
    })

    const { unmount } = render(
      <NetworkMonitorPanel api={monitorApi} managedNetworkApi={bridge} visible />
    )

    fireEvent.click(screen.getByRole('button', { name: 'Settings' }))
    const toggle = (await screen.findByRole('switch', {
      name: 'Force fixed proxy for all traffic'
    })) as HTMLInputElement
    expect(toggle.checked).toBe(false)

    // Ensure no internal engineering jargon leaks into user-facing copy.
    const drawerText = document.body.textContent ?? ''
    expect(drawerText).not.toMatch(
      /Kill-Switch|Seatbelt|Fail-Closed|Statsig|OAuth polling|出口漂移硬拦截/i
    )

    fireEvent.click(toggle)
    await waitFor(() => expect(toggle.checked).toBe(true))
    expect(bridge.savedStates).toHaveLength(1)
    expect(bridge.savedStates[0]?.settings).toMatchObject({
      strictProxy: true,
      proxyUrl: 'http://127.0.0.1:7890',
      claudeProxy: { mode: 'proxy', url: 'http://127.0.0.1:7890' }
    })
    expect(screen.getByText('Proxy locked')).toBeTruthy()

    // Re-mounting reads persisted strictProxy state.
    unmount()
    render(<NetworkMonitorPanel api={monitorApi} managedNetworkApi={bridge} visible />)
    await screen.findByText('Proxy locked')
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }))
    const reopenedToggle = (await screen.findByRole('switch', {
      name: 'Force fixed proxy for all traffic'
    })) as HTMLInputElement
    expect(reopenedToggle.checked).toBe(true)

    fireEvent.click(reopenedToggle)
    await waitFor(() => expect(reopenedToggle.checked).toBe(false))
    expect(bridge.savedStates[1]?.settings.strictProxy).toBe(false)
  })

  it('defaults Claude lightweight guard ON, toggles OFF and persists state with plain-language copy', async () => {
    const bridge = createFakeManagedNetworkBridge({
      revision: 0,
      protectionActive: false,
      settings: {
        strictProxy: false,
        proxyUrl: '',
        blockedHosts: [],
        claudeProxy: { mode: 'auto', url: '' },
        claudeProcessGuard: true,
        claudeTelemetryBlock: true,
        claudeIpLockPolicy: 'strict-ip',
        claudeDnsConsistencyGuard: true,
        claudeDatacenterIpBlock: false,
        claudeAccountProxies: {}
      }
    })

    const { unmount } = render(
      <NetworkMonitorPanel api={monitorApi} managedNetworkApi={bridge} visible />
    )

    fireEvent.click(screen.getByRole('button', { name: 'Settings' }))
    const guardSwitch = (await screen.findByRole('switch', {
      name: 'Claude account lightweight guard'
    })) as HTMLInputElement
    expect(guardSwitch.checked).toBe(true)

    fireEvent.click(guardSwitch)
    await waitFor(() => expect(guardSwitch.checked).toBe(false))
    expect(bridge.savedStates).toHaveLength(1)
    expect(bridge.savedStates[0]?.settings).toMatchObject({
      claudeProcessGuard: false,
      claudeTelemetryBlock: false
    })

    unmount()
    render(<NetworkMonitorPanel api={monitorApi} managedNetworkApi={bridge} visible />)
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }))
    const reopenedGuard = (await screen.findByRole('switch', {
      name: 'Claude account lightweight guard'
    })) as HTMLInputElement
    await waitFor(() => expect(reopenedGuard.checked).toBe(false))
  })
})
