import { describe, expect, it } from 'vitest'
import {
  DEFAULT_SHIELD_SETTINGS,
  type ShieldHealthSnapshot as SharedShieldHealthSnapshot,
  type ShieldSnapshot as SharedShieldSnapshot
} from '../../../../../../shared/security/shield-types'
import { adaptShieldHealthIntoSnapshot, adaptShieldSnapshot } from './shield-panel-backend-adapter'
import { deriveShieldChipState } from './shield-panel-view-model'

function sharedSnapshot(
  settings: Partial<SharedShieldSnapshot['settings']> = {},
  health: SharedShieldHealthSnapshot | null = null
): SharedShieldSnapshot {
  return {
    settings: {
      ...DEFAULT_SHIELD_SETTINGS,
      ...settings
    },
    health
  }
}

describe('shield panel backend adapter', () => {
  it('derives protected tone when default-on without any configured proxy nodes', () => {
    const snapshot = adaptShieldSnapshot('claude', sharedSnapshot())
    expect(snapshot.settings.tier).toBe('standard')
    expect(snapshot.proxyConnected).toBe(true)
    expect(snapshot.checks.some((check) => check.status === 'error')).toBe(false)
    expect(deriveShieldChipState(snapshot)).toEqual({ tone: 'protected', isStale: false })
  })

  it('never enters blocked when no proxy is configured, even if seatbeltAvailable is false or dns/ipv6 report leaks', () => {
    const initial = adaptShieldSnapshot('claude', sharedSnapshot())
    const health: SharedShieldHealthSnapshot = {
      probedAt: Date.now(),
      staleAfterMs: 1000,
      dnsLeak: true,
      ipv6Leak: true,
      seatbeltAvailable: false,
      killSwitchReady: false,
      driftDetected: false
    }
    const probed = adaptShieldHealthIntoSnapshot(initial, health)
    expect(probed.proxyConnected).toBe(true)
    expect(probed.checks.find((check) => check.id === 'seatbelt')?.status).toBe('warn')
    expect(probed.checks.find((check) => check.id === 'killSwitch')?.status).toBe('ok')
    expect(probed.checks.find((check) => check.id === 'dns')?.status).toBe('ok')
    expect(probed.checks.find((check) => check.id === 'ipv6')?.status).toBe('ok')
    expect(deriveShieldChipState(probed)).toEqual({ tone: 'protected', isStale: false })
  })

  it('reports blocked tone when proxy nodes exist and proxy is disconnected or DNS/IPv6 leaks occur', () => {
    const node = {
      id: 'n1',
      name: 'Local',
      protocol: 'socks5' as const,
      host: '127.0.0.1',
      port: 7890
    }
    const disconnected = adaptShieldSnapshot(
      'claude',
      sharedSnapshot(
        { nodes: [node] },
        {
          probedAt: Date.now(),
          staleAfterMs: 60_000,
          dnsLeak: false,
          ipv6Leak: false,
          seatbeltAvailable: true,
          killSwitchReady: false,
          driftDetected: false
        }
      )
    )
    expect(disconnected.proxyConnected).toBe(false)
    expect(disconnected.checks.find((check) => check.id === 'killSwitch')?.status).toBe('error')
    expect(deriveShieldChipState(disconnected).tone).toBe('blocked')

    const leaked = adaptShieldSnapshot(
      'claude',
      sharedSnapshot(
        { nodes: [node] },
        {
          probedAt: Date.now(),
          staleAfterMs: 60_000,
          dnsLeak: true,
          ipv6Leak: true,
          seatbeltAvailable: true,
          killSwitchReady: true,
          driftDetected: false
        }
      )
    )
    expect(leaked.checks.find((check) => check.id === 'dns')?.status).toBe('error')
    expect(leaked.checks.find((check) => check.id === 'ipv6')?.status).toBe('error')
    expect(deriveShieldChipState(leaked).tone).toBe('blocked')
  })
})
