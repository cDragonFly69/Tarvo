import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer as createHttpServer } from 'node:http'
import { createServer as createTcpServer, connect as netConnect } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_MANAGED_NETWORK_SETTINGS } from '../../../shared/network/managed-network'
import { ClaudeAccountIpHistory } from './claude-account-ip-history'
import { ClaudeEgressGuard } from './claude-egress-guard'
import { evaluateClaudeEgressPolicy } from './claude-egress-policy'
import {
  checkExternalClaudeApp,
  checkShellProxyConfig,
  checkSystemClockSkew
} from './claude-leak-health'
import { sanitizeProxyUrl } from './claude-proxy-blocked-log'
import { ClaudeProxyStallGuard } from './claude-proxy-stall-guard'
import { claudeAccountsHaveOwnExits, ManagedNetworkRouting } from './managed-network-routing'
import { validateNetworkSettings } from './network-policy'
import { NetworkService } from './network-service'
import { connectNetworkTarget } from './network-transport'

const tempDirs: string[] = []

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    rmSync(dir, { recursive: true, force: true })
  }
})

describe('Claude stability phase 2: hidden leak health probes', () => {
  it('detects external Claude.app coexistence via injectable probe', async () => {
    const warn = await checkExternalClaudeApp({
      platform: 'darwin',
      probeRunning: async () => true
    })
    expect(warn.id).toBe('external-claude')
    expect(warn.status).toBe('warn')
    expect(warn.detail).toContain('官方 Claude 客户端')

    const ok = await checkExternalClaudeApp({
      platform: 'darwin',
      probeRunning: async () => false
    })
    expect(ok.status).toBe('ok')
  })

  it('scans shell dotfiles read-only for hardcoded proxy/TZ conflicts without modifying files', async () => {
    const home = makeTempDir('tavro-shell-check-')
    const zshrcPath = join(home, '.zshrc')
    const zprofilePath = join(home, '.zprofile')
    const zshrcContent = [
      '# comment export HTTPS_PROXY=http://127.0.0.1:9999',
      'export HTTPS_PROXY="${HTTPS_PROXY:-http://127.0.0.1:7890}"',
      'export HTTP_PROXY="http://127.0.0.1:7890"',
      'export TZ=Asia/Shanghai'
    ].join('\n')
    writeFileSync(zshrcPath, zshrcContent, 'utf8')
    writeFileSync(zprofilePath, 'export ALL_PROXY=http://127.0.0.1:7897\n', 'utf8')

    const result = await checkShellProxyConfig({
      homeDir: home,
      activeProxyUrl: 'http://127.0.0.1:7897'
    })
    expect(result.id).toBe('shell-config')
    expect(result.status).toBe('warn')
    expect(result.detail).toContain('~/.zshrc')
    expect(result.detail).toContain('HTTP_PROXY')
    expect(result.detail).toContain('TZ')
    expect(result.detail).not.toContain('~/.zprofile')
    // Must never modify user files.
    expect(readFileSync(zshrcPath, 'utf8')).toBe(zshrcContent)
  })

  it('flags system clock skew exceeding 5 minutes from proxied Date header', async () => {
    const nowMs = Date.UTC(2026, 11, 29, 12, 0, 0)
    const skewed = await checkSystemClockSkew({
      serverTimeMs: nowMs - 8 * 60 * 1000,
      now: () => nowMs
    })
    expect(skewed.id).toBe('clock-skew')
    expect(skewed.status).toBe('warn')
    expect(skewed.detail).toContain('超过 5 分钟')

    const aligned = await checkSystemClockSkew({
      serverTimeMs: nowMs - 60 * 1000,
      now: () => nowMs
    })
    expect(aligned.status).toBe('ok')
  })
})

describe('Claude stability phase 2: datacenter IP gate', () => {
  it('keeps clock readings aligned as cached probes age and clears stale risk on a route change', async () => {
    let now = 1_000_000
    const guard = new ClaudeEgressGuard({
      now: () => now,
      probeEgress: async () => ({
        ip: '198.51.100.2',
        country: 'US',
        exitKind: 'datacenter',
        serverTimeMs: now
      })
    })
    const request = {
      proxyUrl: 'http://127.0.0.1:7897',
      policy: { claudeIpLockPolicy: 'strict-ip' as const, claudeDnsConsistencyGuard: false }
    }
    await guard.check(request)
    now += 60_000
    await guard.check(request)
    now += 360_000
    expect(guard.getHealthSignals()).toEqual({ serverTimeMs: now, datacenter: true })
    guard.invalidateCache()
    expect(guard.getHealthSignals()).toEqual({ serverTimeMs: null, datacenter: false })
  })

  it('blocks datacenter exit IP only when claudeDatacenterIpBlock is enabled', async () => {
    const offDecision = evaluateClaudeEgressPolicy({
      probe: { ip: '1.2.3.4', country: 'US', dnsCountry: 'US', exitKind: 'datacenter' },
      baseline: null,
      policy: {
        claudeIpLockPolicy: 'strict-ip',
        claudeDnsConsistencyGuard: true,
        claudeDatacenterIpBlock: false
      }
    })
    expect(offDecision.allowed).toBe(true)

    const onDecision = evaluateClaudeEgressPolicy({
      probe: { ip: '1.2.3.4', country: 'US', dnsCountry: 'US', exitKind: 'datacenter' },
      baseline: null,
      policy: {
        claudeIpLockPolicy: 'strict-ip',
        claudeDnsConsistencyGuard: true,
        claudeDatacenterIpBlock: true
      }
    })
    expect(onDecision.allowed).toBe(false)
    if (!onDecision.allowed) {
      expect(onDecision.reason).toBe('datacenter-ip')
    }
  })

  it('trips ClaudeProxyStallGuard fail-closed with plain message when datacenter IP is detected', async () => {
    const guard = new ClaudeProxyStallGuard({
      resolveProxyEndpoint: async () => 'http://127.0.0.1:7897',
      isProtectionEnabled: () => true,
      onTrip: () => {},
      getEgressPolicy: () => ({
        claudeIpLockPolicy: 'off',
        claudeDnsConsistencyGuard: false,
        claudeDatacenterIpBlock: true
      }),
      egressGuard: new ClaudeEgressGuard({
        probeEgress: async () => ({
          ip: '34.10.20.30',
          country: 'US',
          dnsCountry: 'US',
          exitKind: 'datacenter'
        })
      })
    })

    await expect(
      guard.assertEgressAllowed('http://127.0.0.1:7897', {
        host: 'api.anthropic.com',
        port: 443,
        kind: 'connect'
      })
    ).rejects.toThrow('当前出口为机房 IP，已按设置暂停 Claude 连接，请切换住宅节点后继续')

    const snap = guard.snapshot()
    expect(snap.blocked).toBe(true)
    expect(snap.reason).toBe('datacenter-ip')
    expect(snap.recentBlockedRequests[0]?.reasonMessage).toContain('机房 IP')
    guard.dispose()
  })
})

describe('Claude stability phase 2: per-account proxy, chained proxy & same-IP switch warning', () => {
  it('remains backward-compatible with legacy managed-network-settings and sanitizes credentials', () => {
    const legacy = validateNetworkSettings({
      strictProxy: false,
      proxyUrl: '',
      blockedHosts: [],
      claudeProxy: { mode: 'auto', url: '' }
    })
    expect(legacy.claudeDatacenterIpBlock).toBe(false)
    expect(legacy.claudeAccountProxies).toEqual({})

    const withAccounts = validateNetworkSettings({
      ...DEFAULT_MANAGED_NETWORK_SETTINGS,
      claudeProxy: { mode: 'proxy', url: 'http://127.0.0.1:7897' },
      claudeAccountProxies: {
        'acct-1': {
          enabled: true,
          proxyUrl: 'socks5://alice:supersecret@res.example.com:1080',
          upstreamProxyUrl: 'http://127.0.0.1:7890'
        }
      }
    })
    expect(withAccounts.claudeAccountProxies['acct-1']?.proxyUrl).toBe(
      'socks5://alice:supersecret@res.example.com:1080'
    )
    expect(sanitizeProxyUrl('socks5://alice:supersecret@res.example.com:1080')).toBe(
      'socks5://res.example.com:1080'
    )

    const routing = new ManagedNetworkRouting(
      () => withAccounts,
      () => true,
      () => false,
      () => []
    )
    routing.setActiveClaudeAccountId('acct-1')
    expect(routing.claudeRouteFor('api.anthropic.com')).toEqual({
      proxy: 'socks5://alice:supersecret@res.example.com:1080',
      upstreamProxy: 'http://127.0.0.1:7890'
    })
    routing.setActiveClaudeAccountId('acct-2')
    expect(routing.proxyFor('claude', 'api.anthropic.com')).toBe('http://127.0.0.1:7897')
  })

  it('cuts live Claude connections on an account switch only when the exit moves', () => {
    const exits = (claudeAccountProxies: Record<string, unknown>) => {
      const onRouteChanged = vi.fn()
      const settings = validateNetworkSettings({
        ...DEFAULT_MANAGED_NETWORK_SETTINGS,
        claudeProxy: { mode: 'proxy', url: 'http://127.0.0.1:7897' },
        claudeAccountProxies
      })
      const routing = new ManagedNetworkRouting(
        () => settings,
        () => true,
        () => false,
        () => [],
        onRouteChanged
      )
      routing.setActiveClaudeAccountId('acct-1')
      onRouteChanged.mockClear()
      routing.setActiveClaudeAccountId('acct-2')
      return [claudeAccountsHaveOwnExits(settings), onRouteChanged.mock.calls.length]
    }
    const own = { enabled: true, proxyUrl: 'http://res.example.com:1080' }
    expect(exits({})).toEqual([false, 0])
    expect(exits({ 'acct-1': { ...own, enabled: false } })).toEqual([false, 0])
    expect(exits({ 'acct-1': own })).toEqual([true, 1])
  })

  it('tunnels two-hop chained HTTP CONNECT proxies (upstreamProxy -> exitProxy -> target)', async () => {
    const targetServer = createTcpServer((socket) => {
      socket.write('HELLO_CHAINED')
      socket.end()
    })
    await new Promise<void>((resolve) => targetServer.listen(0, '127.0.0.1', resolve))
    const boundPort = (server: ReturnType<typeof createTcpServer>) => {
      const address = server.address()
      if (!address || typeof address === 'string') {
        throw new Error('Expected TCP listener')
      }
      return address.port
    }
    const targetPort = boundPort(targetServer)

    const startConnectProxy = (expectedAuth?: string) =>
      new Promise<{ port: number; close: () => Promise<void>; seenTargets: string[] }>(
        (resolve) => {
          const seenTargets: string[] = []
          const server = createHttpServer((_req, res) => {
            res.statusCode = 405
            res.end()
          })
          server.on('connect', (req, clientSocket, head) => {
            if (expectedAuth && req.headers['proxy-authorization'] !== expectedAuth) {
              clientSocket.write('HTTP/1.1 407 Proxy Auth Required\r\n\r\n')
              clientSocket.destroy()
              return
            }
            seenTargets.push(req.url ?? '')
            const [h, p] = (req.url ?? '').split(':')
            const upstream = netConnect(Number(p), h!, () => {
              clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
              if (head.length) {
                upstream.write(head)
              }
              upstream.pipe(clientSocket)
              clientSocket.pipe(upstream)
            })
            upstream.on('error', () => clientSocket.destroy())
          })
          server.listen(0, '127.0.0.1', () => {
            const port = boundPort(server)
            resolve({
              port,
              seenTargets,
              close: () => new Promise<void>((done) => server.close(() => done()))
            })
          })
        }
      )

    const hop1 = await startConnectProxy()
    const hop2Auth = `Basic ${Buffer.from('resuser:respass').toString('base64')}`
    const hop2 = await startConnectProxy(hop2Auth)

    try {
      const socket = await connectNetworkTarget(
        '127.0.0.1',
        targetPort,
        `http://resuser:respass@127.0.0.1:${hop2.port}`,
        new AbortController().signal,
        { upstreamProxy: `http://127.0.0.1:${hop1.port}`, timeoutMs: 3_000 }
      )
      const received = await new Promise<string>((resolve) => {
        let data = ''
        socket.on('data', (chunk) => {
          data += chunk.toString('utf8')
        })
        socket.on('end', () => resolve(data))
      })
      expect(received).toBe('HELLO_CHAINED')
      expect(hop1.seenTargets).toContain(`127.0.0.1:${hop2.port}`)
      expect(hop2.seenTargets).toContain(`127.0.0.1:${targetPort}`)
    } finally {
      await hop1.close()
      await hop2.close()
      await new Promise<void>((done) => targetServer.close(() => done()))
    }
  })

  it('triggers same-IP switch warning when switching between different Claude accounts on the same exit IP', async () => {
    const dir = makeTempDir('tavro-ip-history-')
    const historyFile = join(dir, 'claude-account-ip-history.json')
    const history = new ClaudeAccountIpHistory(historyFile)
    history.recordAccountExitIp('acct-a', '203.0.113.10', 'http://user:pass@127.0.0.1:7897', 1_000)
    expect(history.listRecords()[0]?.proxyEndpoint).toBe('http://127.0.0.1:7897')

    await history.flush()
    const saved = readFileSync(historyFile, 'utf8')
    expect(saved).not.toContain('203.0.113.10')
    expect(saved).not.toContain('user:pass')
    const restored = ClaudeAccountIpHistory.forSettingsPath(
      join(dir, 'managed-network-settings.json')
    )
    await restored.load()
    const alert = restored.checkSameIpSwitch('acct-b', '203.0.113.10', 2_000)
    expect(alert).not.toBeNull()
    expect(alert?.accountId).toBe('acct-b')
    expect(alert?.otherAccountId).toBe('acct-a')
    expect(alert?.exitIp).toBe('203.0.113.10')

    const noAlertDifferentIp = restored.checkSameIpSwitch('acct-c', '203.0.113.20', 3_000)
    expect(noAlertDifferentIp).toBeNull()
    await restored.flush()

    const settingsPath = join(dir, 'managed-network-settings.json')
    writeFileSync(
      settingsPath,
      JSON.stringify({
        revision: 1,
        settings: {
          ...DEFAULT_MANAGED_NETWORK_SETTINGS,
          claudeProxy: { mode: 'proxy', url: 'http://127.0.0.1:7897' }
        }
      })
    )
    const service = new NetworkService(settingsPath)
    await service.setActiveClaudeAccountId('acct-1', {
      probeEgress: async () => ({ ip: '198.51.100.5' })
    })
    const emitted: unknown[] = []
    service.accountIpHistory.subscribeAlert((a) => emitted.push(a))
    const switchAlert = await service.setActiveClaudeAccountId('acct-2', {
      probeEgress: async () => ({ ip: '198.51.100.5' })
    })
    expect(switchAlert?.accountId).toBe('acct-2')
    expect(switchAlert?.otherAccountId).toBe('acct-1')
    expect(emitted.length).toBe(1)
    service.accountIpHistory.dismissAlert()
    expect(service.accountIpHistory.getAlert()).toBeNull()
    await service.close()
  })
})
