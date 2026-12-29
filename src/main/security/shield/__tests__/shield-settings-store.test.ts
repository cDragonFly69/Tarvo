import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  DEFAULT_SHIELD_SETTINGS,
  SHIELD_HEALTH_STALE_AFTER_MS,
  SHIELD_ISOLATION_DEFAULT_VERSION,
  SHIELD_REDACTED_PASSWORD_MASK
} from '../../../../shared/security/shield-types'
import * as health from '../../../network/managed/claude-leak-health'
import * as tcpProbe from '../../../network/managed/tcp-proxy-probe'
import * as exitProbe from '../shield-exit-probe'
import {
  buildShieldNodeUrl,
  configureShieldSettingsStore,
  resetShieldSettingsStoreForTests,
  ShieldSettingsStore
} from '../shield-settings-store'
import { shieldContext } from '../shield-context'
import { prepareShieldLaunch } from '../shield-session-launch'
import { syncShieldAccountCredentials } from '../shield-account-credentials'
import { ensureShieldAccountProfileDir, shieldAccountHomeEnv } from '../shield-account-isolation'

const tempDirs: string[] = []

function makeStore(): { dir: string; store: ShieldSettingsStore } {
  const dir = mkdtempSync(join(tmpdir(), 'shield-store-'))
  tempDirs.push(dir)
  return { dir, store: new ShieldSettingsStore(dir) }
}

afterEach(() => {
  vi.restoreAllMocks()
  resetShieldSettingsStoreForTests()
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

  it('defaults to enabled lightweight host protection on fresh install', async () => {
    const { store } = makeStore()
    const loaded = await store.load()
    expect(loaded).toEqual(DEFAULT_SHIELD_SETTINGS)
    expect(loaded.enabled).toBe(true)
    expect(loaded.isolationTier).toBe('seatbelt-standard')
    expect(loaded.killSwitchEnabled).toBe(true)
    expect(loaded.blockOnExitDrift).toBe(true)
    expect(loaded.isolationDefaultVersion).toBe(SHIELD_ISOLATION_DEFAULT_VERSION)
  })

  it('migrates legacy vm-isolation and v1 default-off settings while preserving nodes/bindings and v2 opt-out', async () => {
    // 1. Legacy vm-isolation + autoStopVmOnClose -> seatbelt-standard, stripping autoStopVmOnClose
    const legacyVmDir = mkdtempSync(join(tmpdir(), 'shield-migrate-vm-'))
    tempDirs.push(legacyVmDir)
    writeFileSync(
      join(legacyVmDir, 'shield-settings.json'),
      JSON.stringify({
        enabled: true,
        isolationTier: 'vm-isolation',
        killSwitchEnabled: false,
        blockOnExitDrift: false,
        scrubEnvironment: true,
        blockPersonalPrivacyPaths: true,
        autoStopVmOnClose: false,
        isolationDefaultVersion: 1,
        nodes: [{ id: 'n1', name: 'JP', protocol: 'socks5', host: '127.0.0.1', port: 7890 }],
        bindings: [{ agent: 'claude', accountKey: 'acct-1', nodeId: 'n1' }]
      })
    )
    const vmStore = new ShieldSettingsStore(legacyVmDir)
    const migratedVm = await vmStore.load()
    expect(migratedVm.enabled).toBe(true)
    expect(migratedVm.isolationTier).toBe('seatbelt-standard')
    expect(migratedVm.killSwitchEnabled).toBe(true)
    expect(migratedVm.blockOnExitDrift).toBe(true)
    expect(migratedVm.isolationDefaultVersion).toBe(2)
    expect(migratedVm.nodes).toHaveLength(1)
    expect(migratedVm.bindings).toHaveLength(1)
    expect('autoStopVmOnClose' in migratedVm).toBe(false)

    // 2. Legacy v1 default-off -> upgraded to v2 default-on with nodes/bindings intact
    const legacyOffDir = mkdtempSync(join(tmpdir(), 'shield-migrate-v1-off-'))
    tempDirs.push(legacyOffDir)
    writeFileSync(
      join(legacyOffDir, 'shield-settings.json'),
      JSON.stringify({
        enabled: false,
        isolationTier: 'off',
        killSwitchEnabled: false,
        blockOnExitDrift: false,
        scrubEnvironment: true,
        blockPersonalPrivacyPaths: true,
        isolationDefaultVersion: 1,
        nodes: [{ id: 'n2', name: 'US', protocol: 'http', host: '127.0.0.1', port: 8080 }],
        bindings: []
      })
    )
    const offStore = new ShieldSettingsStore(legacyOffDir)
    const migratedOff = await offStore.load()
    expect(migratedOff.enabled).toBe(true)
    expect(migratedOff.isolationTier).toBe('seatbelt-standard')
    expect(migratedOff.isolationDefaultVersion).toBe(2)
    expect(migratedOff.nodes[0]?.id).toBe('n2')

    // 3. Legacy contradictory { enabled: true, isolationTier: 'off' } -> upgraded cleanly to v2 default-on
    const legacyContradictDir = mkdtempSync(join(tmpdir(), 'shield-migrate-contradict-'))
    tempDirs.push(legacyContradictDir)
    writeFileSync(
      join(legacyContradictDir, 'shield-settings.json'),
      JSON.stringify({
        enabled: true,
        isolationTier: 'off',
        killSwitchEnabled: false,
        blockOnExitDrift: false,
        scrubEnvironment: true,
        blockPersonalPrivacyPaths: true,
        isolationDefaultVersion: 1,
        nodes: [],
        bindings: []
      })
    )
    const contradictStore = new ShieldSettingsStore(legacyContradictDir)
    const migratedContradict = await contradictStore.load()
    expect(migratedContradict.enabled).toBe(true)
    expect(migratedContradict.isolationTier).toBe('seatbelt-standard')
    expect(migratedContradict.killSwitchEnabled).toBe(true)
    expect(migratedContradict.blockOnExitDrift).toBe(true)
    expect(migratedContradict.isolationDefaultVersion).toBe(2)

    // 4. Explicit v2 user opt-out must be strictly respected, and partial updates keep enabled/isolationTier paired
    const v2OptOutDir = mkdtempSync(join(tmpdir(), 'shield-v2-optout-'))
    tempDirs.push(v2OptOutDir)
    writeFileSync(
      join(v2OptOutDir, 'shield-settings.json'),
      JSON.stringify({
        enabled: false,
        isolationTier: 'off',
        killSwitchEnabled: true,
        blockOnExitDrift: true,
        scrubEnvironment: true,
        blockPersonalPrivacyPaths: true,
        isolationDefaultVersion: 2,
        nodes: [],
        bindings: []
      })
    )
    const optOutStore = new ShieldSettingsStore(v2OptOutDir)
    const preserved = await optOutStore.load()
    expect(preserved.enabled).toBe(false)
    expect(preserved.isolationTier).toBe('off')
    expect(preserved.isolationDefaultVersion).toBe(2)

    const turnedOn = await optOutStore.updateSettings({ enabled: true })
    expect(turnedOn.settings.enabled).toBe(true)
    expect(turnedOn.settings.isolationTier).toBe('seatbelt-standard')

    const turnedOff = await optOutStore.updateSettings({ enabled: false })
    expect(turnedOff.settings.enabled).toBe(false)
    expect(turnedOff.settings.isolationTier).toBe('off')

    const tierOn = await optOutStore.updateSettings({ isolationTier: 'seatbelt-standard' })
    expect(tierOn.settings.enabled).toBe(true)
    expect(tierOn.settings.isolationTier).toBe('seatbelt-standard')

    const tierOff = await optOutStore.updateSettings({ isolationTier: 'off' })
    expect(tierOff.settings.enabled).toBe(false)
    expect(tierOff.settings.isolationTier).toBe('off')
  })

  it('does not flag dnsLeak or ipv6Leak during probeHealth when no proxy nodes are configured', async () => {
    const { store } = makeStore()
    vi.spyOn(health, 'checkSystemDns').mockResolvedValue({
      id: 'dns',
      status: 'error',
      summary: 'system dns'
    })
    vi.spyOn(health, 'checkGlobalIpv6').mockReturnValue({
      id: 'ipv6',
      status: 'error',
      summary: 'public ipv6'
    })
    const probed = await store.probeHealth({ agent: 'claude', accountKey: 'acct-no-proxy' })
    expect(probed.dnsLeak).toBe(false)
    expect(probed.ipv6Leak).toBe(false)
  })

  it('syncs Grok credentials into writable profile dir without vm subsystem', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'shield-grok-cred-'))
    tempDirs.push(dir)
    const sourceHome = join(dir, 'source-grok')
    const profileDir = join(dir, 'profile-grok')
    mkdirSync(sourceHome, { recursive: true })
    mkdirSync(profileDir, { recursive: true })
    writeFileSync(join(sourceHome, 'auth.json'), JSON.stringify({ token: 'secret-grok' }))
    writeFileSync(join(sourceHome, 'config.json'), JSON.stringify({ model: 'grok-3' }))

    const res = await syncShieldAccountCredentials('grok', profileDir, { sourceHome })
    expect(res.copied.length).toBeGreaterThanOrEqual(3)
    expect(readFileSync(join(profileDir, 'auth.json'), 'utf8')).toContain('secret-grok')
    expect(readFileSync(join(profileDir, '.grok', 'auth.json'), 'utf8')).toContain('secret-grok')
  })

  it('manages account bindings and trusted exit lock/clear', async () => {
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

  it('coalesces concurrent health probes for the same account into one run', async () => {
    const { store } = makeStore()
    await store.updateSettings({ enabled: true, isolationTier: 'seatbelt-standard' })
    await store.upsertNode({
      id: 'n1',
      name: 'Node1',
      protocol: 'socks5',
      host: '127.0.0.1',
      port: 1080
    })
    vi.spyOn(health, 'checkSystemDns').mockResolvedValue({ id: 'dns', status: 'ok', summary: 'ok' })
    vi.spyOn(health, 'checkGlobalIpv6').mockReturnValue({ id: 'ipv6', status: 'ok', summary: 'ok' })
    vi.spyOn(tcpProbe, 'probeTcpProxyEndpoint').mockResolvedValue({ reachable: true, latencyMs: 5 })
    let release!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))
    const probeSpy = vi.spyOn(exitProbe, 'probeShieldExit').mockImplementation(async () => {
      await gate
      return {
        ok: true,
        current: { ip: '198.51.100.1', country: 'US', asn: 'AS1', org: 'o' },
        dns: { id: 'dns', status: 'ok', summary: 'ok' },
        ipv6: { id: 'ipv6', status: 'ok', summary: 'ok' }
      }
    })
    const all = Promise.all([
      store.probeHealth({ agent: 'codex', accountKey: 'acct-1', forceRefresh: true }),
      store.probeHealth({ agent: 'codex', accountKey: 'acct-1', forceRefresh: true }),
      store.probeHealth({ agent: 'codex', accountKey: 'acct-1', forceRefresh: true })
    ])
    // Wait until the in-flight probe reaches the exit probe; concurrent callers
    // must have joined it instead of starting more probes.
    for (let i = 0; i < 200 && probeSpy.mock.calls.length === 0; i++) {
      await new Promise((resolve) => setTimeout(resolve, 10))
    }
    expect(probeSpy).toHaveBeenCalledTimes(1)
    release()
    const results = await all
    expect(results.every((r) => r.exitIp === '198.51.100.1')).toBe(true)
    expect(probeSpy).toHaveBeenCalledTimes(1)
    // A later call after settlement starts a fresh probe.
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

  it('brackets IPv6 literal hosts in buildShieldNodeUrl', () => {
    expect(
      buildShieldNodeUrl({
        id: 'v6-socks',
        name: 'v6',
        protocol: 'socks5',
        host: '::1',
        port: 1080
      })
    ).toBe('socks5h://[::1]:1080')
    expect(
      buildShieldNodeUrl({
        id: 'v6-http',
        name: 'v6-http',
        protocol: 'http',
        host: '2001:db8::1',
        port: 8080
      })
    ).toBe('http://[2001:db8::1]:8080/')
    expect(
      buildShieldNodeUrl({
        id: 'v6-bracketed',
        name: 'v6-bracketed',
        protocol: 'socks5',
        host: '[::1]',
        port: 1080
      })
    ).toBe('socks5h://[::1]:1080')
  })

  it('allows launch with host privacy protection when default-on without proxy nodes, and passes through when off', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'shield-no-proxy-'))
    tempDirs.push(dir)
    const store = configureShieldSettingsStore(dir)

    // Default-on without any configured proxy node must NOT throw SHIELD_PROXY_NOT_CONFIGURED.
    const defaultLaunch = await prepareShieldLaunch({ agent: 'claude', accountKey: 'acct-1' })
    try {
      expect(defaultLaunch.enabled).toBe(true)
      const launchCtx = defaultLaunch.run(() => shieldContext.getStore())
      expect(launchCtx?.policy.tier).toBe('privacy-shield')
      expect(launchCtx?.policy.killSwitchEnabled).toBe(false)
      expect(launchCtx?.policy.driftGuardEnabled).toBe(false)
    } finally {
      await defaultLaunch.dispose()
    }

    await store.updateSettings({ isolationTier: 'off' })
    const offLaunch = await prepareShieldLaunch({ agent: 'claude', accountKey: 'acct-1' })
    expect(offLaunch.enabled).toBe(false)
    await offLaunch.dispose()

    await store.updateSettings({ enabled: false, isolationTier: 'seatbelt-standard' })
    const disabledLaunch = await prepareShieldLaunch({ agent: 'claude', accountKey: 'acct-1' })
    expect(disabledLaunch.enabled).toBe(false)
    await disabledLaunch.dispose()
  })

  it('reuses cached health timezone in prepareShieldLaunch without triggering network exit probes', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'shield-tz-cache-'))
    tempDirs.push(dir)
    const store = configureShieldSettingsStore(dir)
    const probeSpy = vi.spyOn(exitProbe, 'probeShieldExit').mockResolvedValue({
      ok: true,
      current: {
        ip: '203.0.113.20',
        country: 'JP',
        asn: 'AS2516',
        org: 'KDDI',
        timezone: 'Asia/Tokyo'
      },
      dns: { id: 'dns', status: 'ok', summary: 'ok' },
      ipv6: { id: 'ipv6', status: 'ok', summary: 'ok' }
    })
    vi.spyOn(tcpProbe, 'probeTcpProxyEndpoint').mockResolvedValue({ reachable: true, latencyMs: 5 })
    vi.spyOn(health, 'checkSystemDns').mockResolvedValue({ id: 'dns', status: 'ok', summary: 'ok' })
    vi.spyOn(health, 'checkGlobalIpv6').mockReturnValue({ id: 'ipv6', status: 'ok', summary: 'ok' })

    await store.upsertNode({
      id: 'jp-node',
      name: 'JP Node',
      protocol: 'socks5',
      host: '127.0.0.1',
      port: 1080
    })
    await store.updateSettings({
      enabled: true,
      isolationTier: 'seatbelt-standard',
      killSwitchEnabled: false,
      blockOnExitDrift: false
    })
    await store.probeHealth({ agent: 'claude', accountKey: 'acct-jp' })
    expect(probeSpy).toHaveBeenCalledTimes(1)
    expect(store.getCachedTimezone('claude', 'acct-jp')).toBe('Asia/Tokyo')

    const launched = await prepareShieldLaunch({ agent: 'claude', accountKey: 'acct-jp' })
    try {
      expect(probeSpy).toHaveBeenCalledTimes(1)
      const launchTz = launched.run(() => shieldContext.getStore()?.timezone)
      expect(launchTz).toBe('Asia/Tokyo')
    } finally {
      await launched.dispose()
    }
  })

  it('isolates getCachedTimezone by agent and ignores expired health snapshots', async () => {
    const { store } = makeStore()
    await store.upsertNode({
      id: 'node-sg',
      name: 'SG Node',
      protocol: 'http',
      host: '127.0.0.1',
      port: 8888
    })
    vi.spyOn(health, 'checkSystemDns').mockResolvedValue({ id: 'dns', status: 'ok', summary: 'ok' })
    vi.spyOn(health, 'checkGlobalIpv6').mockReturnValue({ id: 'ipv6', status: 'ok', summary: 'ok' })
    vi.spyOn(tcpProbe, 'probeTcpProxyEndpoint').mockResolvedValue({ reachable: true, latencyMs: 5 })
    vi.spyOn(exitProbe, 'probeShieldExit').mockResolvedValue({
      ok: true,
      current: {
        ip: '198.51.100.2',
        country: 'SG',
        asn: 'AS1',
        org: 'SG',
        timezone: 'Asia/Singapore'
      },
      dns: { id: 'dns', status: 'ok', summary: 'ok' },
      ipv6: { id: 'ipv6', status: 'ok', summary: 'ok' }
    })

    const baseNow = 1_750_000_000_000
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(baseNow)
    await store.probeHealth({ agent: 'codex', accountKey: 'acct-codex' })

    // Same-agent fallback works, but another agent must not inherit codex's cached timezone.
    expect(store.getCachedTimezone('codex', 'acct-other')).toBe('Asia/Singapore')
    expect(store.getCachedTimezone('claude', 'acct-claude')).toBeUndefined()

    // Expired snapshots are ignored.
    nowSpy.mockReturnValue(baseNow + SHIELD_HEALTH_STALE_AFTER_MS + 1)
    expect(store.getCachedTimezone('codex', 'acct-codex')).toBeUndefined()
    expect(store.getCachedTimezone('codex', 'acct-other')).toBeUndefined()
  })
})
