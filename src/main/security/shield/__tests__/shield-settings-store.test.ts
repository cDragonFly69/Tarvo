import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  SHIELD_HEALTH_STALE_AFTER_MS,
  SHIELD_REDACTED_PASSWORD_MASK,
  SHIELD_VM_ISOLATION_NOTICE
} from '../../../../shared/security/shield-types'
import * as health from '../../../network/managed/claude-leak-health'
import * as tcpProbe from '../../../network/managed/tcp-proxy-probe'
import * as exitProbe from '../shield-exit-probe'
import { ShieldSettingsStore } from '../shield-settings-store'
import { ensureShieldAccountProfileDir, shieldAccountHomeEnv } from '../shield-account-isolation'

const tempDirs: string[] = []

function makeStore(): { dir: string; store: ShieldSettingsStore } {
  const dir = mkdtempSync(join(tmpdir(), 'shield-store-'))
  tempDirs.push(dir)
  return { dir, store: new ShieldSettingsStore(dir) }
}

afterEach(() => {
  vi.restoreAllMocks()
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) {
      rmSync(dir, { recursive: true, force: true })
    }
  }
})

describe('shield-settings-store', () => {
  it('performs node CRUD, preserves masked passwords, and redacts passwords in snapshots', async () => {
    const { dir, store } = makeStore()
    const created = await store.upsertNode({
      id: 'node-us',
      name: 'US West',
      protocol: 'socks5',
      host: '127.0.0.1',
      port: 1080,
      username: 'alice',
      password: 'super-secret-password',
      timezone: 'America/Los_Angeles'
    })
    expect(created.settings.nodes).toHaveLength(1)
    expect(created.settings.nodes[0]?.password).toBe(SHIELD_REDACTED_PASSWORD_MASK)

    // Updating node metadata with masked password must preserve the underlying secret.
    await store.upsertNode({
      id: 'node-us',
      name: 'US West 2',
      protocol: 'socks5',
      host: '127.0.0.1',
      port: 1081,
      username: 'alice',
      password: SHIELD_REDACTED_PASSWORD_MASK,
      timezone: 'America/Los_Angeles'
    })

    const reloaded = new ShieldSettingsStore(dir)
    const raw = await reloaded.load()
    expect(raw.nodes[0]?.name).toBe('US West 2')
    expect(raw.nodes[0]?.port).toBe(1081)
    expect(raw.nodes[0]?.password).toBe('super-secret-password')

    const afterDelete = await reloaded.deleteNode('node-us')
    expect(afterDelete.settings.nodes).toHaveLength(0)
  })

  it('manages account bindings, trusted exit lock/clear, and vm-isolation notice', async () => {
    const { store } = makeStore()
    await store.upsertNode({
      id: 'node-jp',
      name: 'Tokyo',
      protocol: 'http',
      host: '127.0.0.1',
      port: 8080,
      timezone: 'Asia/Tokyo'
    })
    const bound = await store.bindAccount({
      agent: 'claude',
      accountKey: 'alice.smith@example.com',
      nodeId: 'node-jp',
      trustedExitIp: '203.0.113.10',
      trustedCountry: 'JP',
      trustedTimezone: 'Asia/Tokyo',
      trustedAt: 1700000000000
    })
    expect(bound.settings.bindings).toHaveLength(1)
    expect(bound.profileRoot).toContain('shield-profiles')

    const cleared = await store.clearTrustedExit({
      agent: 'claude',
      accountKey: 'alice.smith@example.com'
    })
    expect(cleared.settings.bindings[0]?.trustedExitIp).toBeUndefined()
    expect(cleared.settings.bindings[0]?.trustedCountry).toBeUndefined()

    const vmSnap = await store.updateSettings({ isolationTier: 'vm-isolation' })
    expect(vmSnap.vmIsolationNotice).toBe(SHIELD_VM_ISOLATION_NOTICE)
  })

  it('caches health probes for 30 minutes and bypasses cache on forceRefresh', async () => {
    const { store } = makeStore()
    await store.upsertNode({
      id: 'node-us',
      name: 'US',
      protocol: 'http',
      host: '127.0.0.1',
      port: 8888,
      timezone: 'America/Los_Angeles'
    })
    await store.bindAccount({
      agent: 'codex',
      accountKey: 'acct-1',
      nodeId: 'node-us'
    })

    vi.spyOn(health, 'checkSystemDns').mockResolvedValue({ id: 'dns', status: 'ok', summary: 'ok' })
    vi.spyOn(health, 'checkGlobalIpv6').mockReturnValue({ id: 'ipv6', status: 'ok', summary: 'ok' })
    vi.spyOn(tcpProbe, 'probeTcpProxyEndpoint').mockResolvedValue({ reachable: true, latencyMs: 5 })
    const probeSpy = vi.spyOn(exitProbe, 'probeShieldExit').mockResolvedValue({
      ok: true,
      current: {
        ip: '198.51.100.1',
        country: 'US',
        asn: 'AS15169',
        org: 'Google',
        city: 'Mountain View',
        timezone: 'America/Los_Angeles'
      },
      dns: { id: 'dns', status: 'ok', summary: 'ok' },
      ipv6: { id: 'ipv6', status: 'ok', summary: 'ok' }
    })

    const first = await store.probeHealth({ agent: 'codex', accountKey: 'acct-1' })
    expect(first.staleAfterMs).toBe(SHIELD_HEALTH_STALE_AFTER_MS)
    expect(first.exitIp).toBe('198.51.100.1')
    expect(first.timezone).toBe('America/Los_Angeles')
    expect(probeSpy).toHaveBeenCalledTimes(1)

    // Second call within 30 minutes hits cache.
    const second = await store.probeHealth({ agent: 'codex', accountKey: 'acct-1' })
    expect(second.exitIp).toBe('198.51.100.1')
    expect(probeSpy).toHaveBeenCalledTimes(1)

    // forceRefresh triggers a fresh probe.
    await store.probeHealth({ agent: 'codex', accountKey: 'acct-1', forceRefresh: true })
    expect(probeSpy).toHaveBeenCalledTimes(2)
  })

  it('redacts passwords, emails, and user home paths in diagnostic reports', async () => {
    const { store } = makeStore()
    await store.updateSettings({ enabled: true })
    await store.upsertNode({
      id: 'n1',
      name: 'Node1',
      protocol: 'socks5',
      host: '127.0.0.1',
      port: 1080,
      password: 'my-secret-password'
    })
    await store.bindAccount({
      agent: 'antigravity',
      accountKey: 'dragonfly.user@example.com',
      nodeId: 'n1'
    })
    store.recordBlockedReason('Blocked /Users/dragonfly/.ssh/id_rsa for dragonfly.user@example.com')

    const report = await store.exportRedactedReport()
    expect(report.markdown).not.toContain('my-secret-password')
    expect(report.markdown).not.toContain('dragonfly.user@example.com')
    expect(report.markdown).not.toContain('/Users/dragonfly/')
    expect(report.markdown).toContain('d***@example.com')
    expect(report.markdown).toContain('/Users/<redacted>/')
  })

  it('creates isolated per-account profile directories and maps agent env keys', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'shield-iso-'))
    tempDirs.push(dir)
    const profileDir = await ensureShieldAccountProfileDir(dir, 'dsh', '../alice@example.com')
    expect(profileDir.startsWith(join(dir, 'shield-profiles', 'dsh'))).toBe(true)
    expect(profileDir).not.toContain('..')
    expect(shieldAccountHomeEnv('claude', profileDir)).toEqual({ CLAUDE_CONFIG_DIR: profileDir })
    expect(shieldAccountHomeEnv('codex', profileDir)).toEqual({ CODEX_HOME: profileDir })
    expect(shieldAccountHomeEnv('antigravity', profileDir)).toEqual({
      ANTIGRAVITY_HOME: profileDir
    })
    expect(shieldAccountHomeEnv('dsh', profileDir)).toEqual({ DSH_HOME: profileDir })
  })
})
