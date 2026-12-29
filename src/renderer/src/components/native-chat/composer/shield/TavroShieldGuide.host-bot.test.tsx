// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TavroShieldGuide } from './TavroShieldGuide'
import type { UseTavroShieldPanelResult } from './use-tavro-shield-panel'

vi.mock('@/i18n/use-translate', () => ({
  useTranslate: () => (_key: string, fallback?: string) => fallback ?? _key
}))

function panel(tier: 'off' | 'standard' | 'container'): UseTavroShieldPanelResult {
  return {
    snapshot: {
      engine: 'claude',
      account: { id: 'acc', label: 'work', boundNodeId: null, trustedExit: null },
      settings: {
        tier,
        killSwitchEnabled: false,
        driftGuardEnabled: false,
        privacySanitizeEnabled: false
      },
      exit: null,
      trustedExit: null,
      driftDetected: false,
      proxyConnected: false,
      lastProbedAt: null,
      checks: [],
      nodes: [],
      vmRuntime: {
        available: true,
        backend: 'orbstack',
        version: '2',
        vmName: 'orbstack',
        state: 'running',
        installHint: '',
        installedAppName: 'OrbStack'
      }
    },
    chipTone: 'protected',
    isStale: false,
    loading: false,
    probing: false,
    saving: false,
    autoConfiguring: false,
    launchingVm: false,
    vmSetupProgress: null,
    testingNodeId: null,
    error: null,
    actionNotice: null,
    isFallbackMode: false,
    reload: async () => {},
    probeHealth: async () => {},
    updateSettings: async () => false,
    autoConfigureProxy: async () => {},
    launchVmApp: async () => {},
    setupVmIsolation: async () => {},
    openVmInstallPage: async () => {},
    openOrbStackDownload: async () => {},
    switchToStandardAndAutoConfigure: async () => {},
    upsertNode: async () => {},
    deleteNode: async () => {},
    testNode: async () => null,
    bindAccount: async () => {},
    trustNewExit: async () => {},
    clearTrustedExit: async () => {},
    exportReport: async () => ''
  } as UseTavroShieldPanelResult
}

afterEach(() => {
  cleanup()
})

describe('TavroShieldGuide host bot note', () => {
  it('explains that the steward stays on this computer when full isolation is on', () => {
    render(
      <TavroShieldGuide
        panel={panel('container')}
        hostBot
        onOpenNetworkPanel={() => {}}
        onClose={() => {}}
      />
    )
    expect(screen.getByTestId('shield-guide-host-bot').textContent).toContain(
      'The agent steward stays on this computer'
    )
  })

  it('stays quiet for a normal project workspace', () => {
    render(
      <TavroShieldGuide
        panel={panel('container')}
        onOpenNetworkPanel={() => {}}
        onClose={() => {}}
      />
    )
    expect(screen.queryByTestId('shield-guide-host-bot')).toBeNull()
  })
})
