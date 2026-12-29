import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_MANAGED_NETWORK_SETTINGS,
  type ManagedNetworkSettings,
  type ManagedNetworkStatus
} from '../../../../shared/network/managed-network'
import * as health from '../../../network/managed/claude-leak-health'
import { saveManagedNetworkSettings } from '../../../network/managed/managed-network-settings-save'
import * as networkDesktop from '../../../network/managed/network-desktop'
import { NetworkSettingsStore } from '../../../network/managed/network-settings-store'
import * as tcpProbe from '../../../network/managed/tcp-proxy-probe'
import * as exitProbe from '../shield-exit-probe'
import { shieldContext } from '../shield-context'
import { prepareShieldLaunch } from '../shield-session-launch'
import {
  configureShieldSettingsStore,
  resetShieldSettingsStoreForTests
} from '../shield-settings-store'
import { TavroShieldBlockedError } from '../shield-types'

const tempDirs: string[] = []

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'shield-network-sync-'))
  tempDirs.push(dir)
  return dir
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

async function saveManaged(
  dir: string,
  next: ManagedNetworkSettings,
  previous: ManagedNetworkSettings = DEFAULT_MANAGED_NETWORK_SETTINGS
): Promise<void> {
  const networkStore = new NetworkSettingsStore(join(dir, 'managed-network-settings.json'))
  let applied = next
  const snapshot = (): ManagedNetworkStatus => ({
    settings: applied,
    revision: 1,
    protectionActive: false
  })
  await saveManagedNetworkSettings({
    raw: { settings: next, revision: 0 },
    store: networkStore,
    previous,
    protectionActive: false,
    endpoints: [],
    start: async () => {},
    activeConnections: () => [],
    finish: () => {},
    applyActiveSettings: (settings) => {
      applied = settings
    },
    snapshot
  })
}

describe('shield managed-network proxy sync', () => {
  it('syncs loopback proxy node in ShieldSettingsStore on managed network save while preserving node id, bindings, and remote nodes', async () => {
    const dir = makeTempDir()
    const shieldStore = configureShieldSettingsStore(dir)

    await shieldStore.upsertNode({
      id: 'local-node-1',
      name: '本机代理 (127.0.0.1:7890)',
      protocol: 'socks5',
      host: '127.0.0.1',
      port: 7890
    })
    await shieldStore.upsertNode({
      id: 'remote-node-1',
      name: 'Tokyo Custom Proxy',
      protocol: 'http',
      host: '203.0.113.50',
      port: 8443
    })
    await shieldStore.bindAccount({
      agent: 'claude',
      accountKey: 'acct-1',
      nodeId: 'local-node-1'
    })

    // Populate cached health & blocked reason to verify they are cleared on sync.
    vi.spyOn(health, 'checkSystemDns').mockResolvedValue({ id: 'dns', status: 'ok', summary: 'ok' })
    vi.spyOn(health, 'checkGlobalIpv6').mockReturnValue({ id: 'ipv6', status: 'ok', summary: 'ok' })
    vi.spyOn(tcpProbe, 'probeTcpProxyEndpoint').mockResolvedValue({ reachable: true, latencyMs: 5 })
    vi.spyOn(exitProbe, 'probeShieldExit').mockResolvedValue({
      ok: true,
      current: { ip: '198.51.100.2', country: 'JP', asn: 'AS1', org: 'JP' },
      dns: { id: 'dns', status: 'ok', summary: 'ok' },
      ipv6: { id: 'ipv6', status: 'ok', summary: 'ok' }
    })
    await shieldStore.probeHealth({ agent: 'claude', accountKey: 'acct-1' })
    shieldStore.recordBlockedReason('stale blocked reason')
    const beforeSnap = await shieldStore.getSnapshot({ agent: 'claude', accountKey: 'acct-1' })
    expect(beforeSnap.health?.lastBlockedReason).toBe('stale blocked reason')

    await saveManaged(
      dir,
      {
        ...DEFAULT_MANAGED_NETWORK_SETTINGS,
        proxyUrl: 'http://127.0.0.1:1082'
      },
      {
        ...DEFAULT_MANAGED_NETWORK_SETTINGS,
        proxyUrl: 'http://127.0.0.1:7890'
      }
    )

    const afterSnap = await shieldStore.getSnapshot({ agent: 'claude', accountKey: 'acct-1' })
    expect(afterSnap.settings.nodes).toEqual([
      {
        id: 'local-node-1',
        name: '本机代理 (127.0.0.1:1082)',
        protocol: 'http',
        host: '127.0.0.1',
        port: 1082
      },
      {
        id: 'remote-node-1',
        name: 'Tokyo Custom Proxy',
        protocol: 'http',
        host: '203.0.113.50',
        port: 8443
      }
    ])
    expect(afterSnap.settings.bindings).toEqual([
      {
        agent: 'claude',
        accountKey: 'acct-1',
        nodeId: 'local-node-1'
      }
    ])
    expect(afterSnap.health).toBeNull()
  })

  it('falls back to claudeProxy.url when claudeProxy.mode is proxy and proxyUrl is empty, without touching empty node lists', async () => {
    const dir = makeTempDir()
    const shieldStore = configureShieldSettingsStore(dir)

    // Empty nodes: saving managed network must not create nodes or force-enable Shield.
    await saveManaged(dir, {
      ...DEFAULT_MANAGED_NETWORK_SETTINGS,
      proxyUrl: '',
      claudeProxy: { mode: 'proxy', url: 'http://127.0.0.1:1082' }
    })
    const emptySnap = await shieldStore.getSnapshot()
    expect(emptySnap.settings.enabled).toBe(false)
    expect(emptySnap.settings.nodes).toHaveLength(0)

    await shieldStore.upsertNode({
      id: 'local-node-2',
      name: 'Local proxy (127.0.0.1:7890)',
      protocol: 'http',
      host: '127.0.0.1',
      port: 7890
    })

    await saveManaged(dir, {
      ...DEFAULT_MANAGED_NETWORK_SETTINGS,
      proxyUrl: '',
      claudeProxy: { mode: 'proxy', url: 'http://127.0.0.1:1082' }
    })

    const syncedSnap = await shieldStore.getSnapshot()
    expect(syncedSnap.settings.nodes[0]).toMatchObject({
      id: 'local-node-2',
      name: '本机代理 (127.0.0.1:1082)',
      protocol: 'http',
      host: '127.0.0.1',
      port: 1082
    })
  })

  it('auto-heals stale dead loopback node in prepareShieldLaunch when managed network loopback proxy is reachable', async () => {
    const dir = makeTempDir()
    const shieldStore = configureShieldSettingsStore(dir)
    await shieldStore.upsertNode({
      id: 'local-node-heal',
      name: '本机代理 (127.0.0.1:7890)',
      protocol: 'socks5',
      host: '127.0.0.1',
      port: 7890
    })
    await shieldStore.bindAccount({
      agent: 'claude',
      accountKey: 'acct-heal',
      nodeId: 'local-node-heal'
    })
    await shieldStore.updateSettings({
      enabled: true,
      isolationTier: 'seatbelt-standard',
      killSwitchEnabled: true,
      blockOnExitDrift: false
    })

    let capturedRoutePort: number | undefined
    const fakeNetwork = {
      settingsSnapshot: (): ManagedNetworkStatus => ({
        settings: {
          ...DEFAULT_MANAGED_NETWORK_SETTINGS,
          proxyUrl: 'http://127.0.0.1:1082'
        },
        revision: 1,
        protectionActive: true
      }),
      withShieldSession: vi.fn(
        async (
          req: { route?: { config?: { defaultServer?: { port?: number } } } },
          fn: () => Promise<void>
        ) => {
          capturedRoutePort = req.route?.config?.defaultServer?.port
          await fn()
        }
      )
    }
    vi.spyOn(networkDesktop, 'getManagedNetworkIfConfigured').mockReturnValue(
      fakeNetwork as unknown as ReturnType<typeof networkDesktop.getManagedNetworkIfConfigured>
    )
    vi.spyOn(tcpProbe, 'probeTcpProxyEndpoint').mockImplementation(async (endpoint) => {
      if (endpoint.includes(':1082')) {
        return { reachable: true, latencyMs: 3 }
      }
      return { reachable: false, latencyMs: null, error: 'ECONNREFUSED' }
    })

    const prepared = await prepareShieldLaunch({ agent: 'claude', accountKey: 'acct-heal' })
    try {
      expect(capturedRoutePort).toBe(1082)
      const reloaded = await shieldStore.load()
      expect(reloaded.nodes[0]).toMatchObject({
        id: 'local-node-heal',
        name: '本机代理 (127.0.0.1:1082)',
        protocol: 'http',
        host: '127.0.0.1',
        port: 1082
      })
    } finally {
      await prepared.dispose()
    }
  })

  it('fails closed with SHIELD_PROXY_UNREACHABLE and clear guidance when neither Shield node nor managed network proxy is reachable', async () => {
    const dir = makeTempDir()
    const shieldStore = configureShieldSettingsStore(dir)
    await shieldStore.upsertNode({
      id: 'local-node-dead',
      name: '本机代理 (127.0.0.1:7890)',
      protocol: 'socks5',
      host: '127.0.0.1',
      port: 7890
    })
    await shieldStore.updateSettings({
      enabled: true,
      isolationTier: 'seatbelt-standard',
      killSwitchEnabled: true,
      blockOnExitDrift: false
    })

    const fakeNetwork = {
      settingsSnapshot: (): ManagedNetworkStatus => ({
        settings: {
          ...DEFAULT_MANAGED_NETWORK_SETTINGS,
          proxyUrl: 'http://127.0.0.1:1082'
        },
        revision: 1,
        protectionActive: true
      }),
      withShieldSession: vi.fn()
    }
    vi.spyOn(networkDesktop, 'getManagedNetworkIfConfigured').mockReturnValue(
      fakeNetwork as unknown as ReturnType<typeof networkDesktop.getManagedNetworkIfConfigured>
    )
    vi.spyOn(tcpProbe, 'probeTcpProxyEndpoint').mockResolvedValue({
      reachable: false,
      latencyMs: null,
      error: 'ECONNREFUSED'
    })

    await expect(
      prepareShieldLaunch({ agent: 'claude', accountKey: 'acct-dead' })
    ).rejects.toMatchObject({
      name: TavroShieldBlockedError.name,
      code: 'SHIELD_PROXY_UNREACHABLE',
      message: expect.stringContaining('127.0.0.1:7890')
    })
    await expect(
      prepareShieldLaunch({ agent: 'claude', accountKey: 'acct-dead' })
    ).rejects.toMatchObject({
      message: expect.stringContaining('重新识别本机代理')
    })
  })

  it('auto-heals stale dead loopback node in vm-isolation mode even when killSwitchEnabled and blockOnExitDrift are false', async () => {
    const dir = makeTempDir()
    const shieldStore = configureShieldSettingsStore(dir)
    await shieldStore.upsertNode({
      id: 'local-node-vm-heal',
      name: '本机代理 (127.0.0.1:7890)',
      protocol: 'socks5',
      host: '127.0.0.1',
      port: 7890
    })
    await shieldStore.bindAccount({
      agent: 'claude',
      accountKey: 'acct-vm-heal',
      nodeId: 'local-node-vm-heal'
    })
    await shieldStore.updateSettings({
      enabled: true,
      isolationTier: 'vm-isolation',
      killSwitchEnabled: false,
      blockOnExitDrift: false
    })

    let capturedRoutePort: number | undefined
    const fakeNetwork = {
      settingsSnapshot: (): ManagedNetworkStatus => ({
        settings: {
          ...DEFAULT_MANAGED_NETWORK_SETTINGS,
          proxyUrl: 'http://127.0.0.1:1082'
        },
        revision: 1,
        protectionActive: true
      }),
      withShieldSession: vi.fn(
        async (
          req: { policy: unknown; route?: { config?: { defaultServer?: { port?: number } } } },
          fn: () => Promise<void>
        ) => {
          capturedRoutePort = req.route?.config?.defaultServer?.port
          await shieldContext.run(
            {
              policy: req.policy as never,
              vm: { host: 'orbstack', name: 'tavro-vm', workspace: '/workspace', profile: dir }
            },
            fn
          )
        }
      )
    }
    vi.spyOn(networkDesktop, 'getManagedNetworkIfConfigured').mockReturnValue(
      fakeNetwork as unknown as ReturnType<typeof networkDesktop.getManagedNetworkIfConfigured>
    )
    vi.spyOn(tcpProbe, 'probeTcpProxyEndpoint').mockImplementation(async (endpoint) => {
      if (endpoint.includes(':1082')) {
        return { reachable: true, latencyMs: 3 }
      }
      return { reachable: false, latencyMs: null, error: 'ECONNREFUSED' }
    })

    const prepared = await prepareShieldLaunch({ agent: 'claude', accountKey: 'acct-vm-heal' })
    try {
      expect(capturedRoutePort).toBe(1082)
      const reloaded = await shieldStore.load()
      expect(reloaded.nodes[0]).toMatchObject({
        id: 'local-node-vm-heal',
        name: '本机代理 (127.0.0.1:1082)',
        protocol: 'http',
        host: '127.0.0.1',
        port: 1082
      })
    } finally {
      await prepared.dispose()
    }
  })
})
