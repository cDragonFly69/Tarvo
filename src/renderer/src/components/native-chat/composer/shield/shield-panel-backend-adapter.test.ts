import { describe, expect, it } from 'vitest'
import type {
  ShieldHealthSnapshot as SharedShieldHealthSnapshot,
  ShieldSnapshot as SharedShieldSnapshot,
  ShieldVmRuntimeStatus
} from '../../../../../../shared/security/shield-types'
import { adaptShieldHealthIntoSnapshot, adaptShieldSnapshot } from './shield-panel-backend-adapter'

function vmRuntime(available: boolean): ShieldVmRuntimeStatus {
  return {
    available,
    backend: 'container',
    version: null,
    vmName: available ? 'tavro-vm' : null,
    state: available ? 'running' : 'missing',
    installHint: ''
  }
}

function sharedSnapshot(
  settings: Partial<SharedShieldSnapshot['settings']> = {}
): SharedShieldSnapshot {
  return {
    settings: {
      enabled: true,
      isolationTier: 'vm-isolation',
      killSwitchEnabled: true,
      blockOnExitDrift: true,
      scrubEnvironment: true,
      blockPersonalPrivacyPaths: true,
      nodes: [],
      bindings: [],
      ...settings
    },
    health: {
      probedAt: 1,
      staleAfterMs: 1000,
      vmRuntime: vmRuntime(true),
      dnsLeak: false,
      ipv6Leak: false,
      seatbeltAvailable: true,
      killSwitchReady: false,
      driftDetected: false
    }
  }
}

describe('shield panel backend adapter', () => {
  it('treats a ready container runtime as isolated when the host kill switch is not ready', () => {
    const snapshot = adaptShieldSnapshot('claude', sharedSnapshot())
    expect(snapshot.settings.tier).toBe('container')
    expect(snapshot.checks.find((check) => check.id === 'killSwitch')?.status).toBe('ok')
    expect(snapshot.checks.find((check) => check.id === 'seatbelt')?.status).toBe('ok')
    expect(snapshot.checks.some((check) => check.status === 'error')).toBe(false)
  })

  it('keeps the live health probe verdict aligned with the initial load', () => {
    const initial = adaptShieldSnapshot('claude', sharedSnapshot())
    const health: SharedShieldHealthSnapshot = {
      probedAt: 2,
      staleAfterMs: 1000,
      vmRuntime: vmRuntime(true),
      dnsLeak: false,
      ipv6Leak: false,
      seatbeltAvailable: false,
      killSwitchReady: false,
      driftDetected: false
    }
    const probed = adaptShieldHealthIntoSnapshot(initial, health)
    expect(probed.checks.find((check) => check.id === 'killSwitch')?.status).toBe('ok')
    expect(probed.checks.find((check) => check.id === 'seatbelt')?.status).toBe('ok')
    expect(probed.proxyConnected).toBe(true)
  })

  it('still reports killSwitch error when the container runtime is unavailable', () => {
    const base = sharedSnapshot()
    const snapshot = adaptShieldSnapshot('claude', {
      ...base,
      health: { ...base.health!, vmRuntime: vmRuntime(false) }
    })
    expect(snapshot.checks.find((check) => check.id === 'killSwitch')?.status).toBe('error')
    expect(snapshot.checks.find((check) => check.id === 'seatbelt')?.status).toBe('error')
  })
})
