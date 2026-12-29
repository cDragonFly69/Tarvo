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

  it('keeps no-proxy default-on protected even after a health probe with killSwitchReady=false', () => {
    const initial = adaptShieldSnapshot('claude', sharedSnapshot())
    const health: SharedShieldHealthSnapshot = {
      probedAt: Date.now(),
      staleAfterMs: 1000,
      dnsLeak: false,
      ipv6Leak: false,
      seatbeltAvailable: true,
      killSwitchReady: false,
      driftDetected: false
    }
    const probed = adaptShieldHealthIntoSnapshot(initial, health)
    expect(probed.proxyConnected).toBe(true)
    expect(probed.checks.find((check) => check.id === 'killSwitch')?.status).toBe('ok')
    expect(deriveShieldChipState(probed)).toEqual({ tone: 'protected', isStale: false })
  })

  it('reports blocked tone when proxy nodes exist but proxy is disconnected', () => {
    const withNode = sharedSnapshot(
      {
        nodes: [{ id: 'n1', name: 'Local', protocol: 'socks5', host: '127.0.0.1', port: 7890 }]
      },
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
    const snapshot = adaptShieldSnapshot('claude', withNode)
    expect(snapshot.proxyConnected).toBe(false)
    expect(snapshot.checks.find((check) => check.id === 'killSwitch')?.status).toBe('error')
    expect(deriveShieldChipState(snapshot).tone).toBe('blocked')
  })
})
