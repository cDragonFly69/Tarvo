import { afterEach, expect, it, vi } from 'vitest'
import { createServer } from 'node:net'
import { once } from 'node:events'
import * as health from '../../../network/managed/claude-leak-health'
import * as tcpProbe from '../../../network/managed/tcp-proxy-probe'
import * as transport from '../../../network/node-proxy-fetch'
import { ManagedNetworkRouting } from '../../../network/managed/managed-network-routing'
import { DEFAULT_MANAGED_NETWORK_SETTINGS } from '../../../../shared/network/managed-network'
import { DEFAULT_SHIELD_SETTINGS } from '../../../../shared/security/shield-types'
import { probeShieldExit } from '../shield-exit-probe'
import { runShieldHealthProbe, testShieldProxyNode } from '../shield-health-probe'
import { withShieldLaunch } from '../shield-launch'
import * as seatbelt from '../shield-seatbelt-profile'
import { TavroShieldBlockedError } from '../shield-types'

afterEach(() => {
  vi.restoreAllMocks()
})
function diagnostics(dns: 'warn' | 'ok' | 'error', ipv6: 'warn' | 'ok' | 'error') {
  vi.spyOn(health, 'checkSystemDns').mockResolvedValue({ id: 'dns', status: dns, summary: 'DNS' })
  vi.spyOn(health, 'checkGlobalIpv6').mockReturnValue({ id: 'ipv6', status: ipv6, summary: 'IPv6' })
}
function snapshot(asn = 'AS1234') {
  return Response.json({ country: 'US', ip: '192.0.2.1', asn, org: 'test' })
}
async function strictLaunch(killSwitchEnabled = true) {
  const server = createServer((s) => s.end()).listen(0, '127.0.0.1')
  try {
    await once(server, 'listening')
    const address = server.address()
    if (!address || typeof address === 'string') {
      throw new Error('No listener')
    }
    const defaultServer = {
      host: '127.0.0.1',
      port: address.port,
      protocol: 'http' as const,
      username: '',
      password: ''
    }
    const route = {
      accountId: 'a',
      accounts: [{ id: 'a' }],
      config: { version: 1 as const, defaultServer, overrides: {}, proxyDnsViaSocks: false }
    }
    const policy = {
      tier: 'standard' as const,
      driftGuardEnabled: true,
      killSwitchEnabled,
      allowedWorkspacePaths: [],
      allowedLoopbackPorts: []
    }
    return await withShieldLaunch(
      { policy, route, provider: 'claude', forceRefresh: true },
      async () => {
        throw new Error('Listener reached')
      },
      async () => {
        throw new Error('Launch reached')
      }
    )
  } finally {
    server.close()
  }
}
it.each([
  ['error', 'ok', 'SHIELD_DNS_LEAK'],
  ['ok', 'error', 'SHIELD_IPV6_LEAK']
] as const)('blocks before launch for DNS %s and IPv6 %s', async (dns, ipv6, code) => {
  diagnostics(dns, ipv6)
  vi.spyOn(transport, 'nodeProxyFetch').mockResolvedValue(snapshot())
  await expect(strictLaunch()).rejects.toMatchObject({ name: 'TavroShieldBlockedError', code })
})
it.each([
  ['warn', 'ok', 'SHIELD_DNS_LEAK'],
  ['ok', 'warn', 'SHIELD_IPV6_LEAK']
] as const)('blocks DNS %s or IPv6 %s warnings without a kill switch', async (dns, ipv6, code) => {
  diagnostics(dns, ipv6)
  vi.spyOn(transport, 'nodeProxyFetch').mockResolvedValue(snapshot())
  await expect(strictLaunch(false)).rejects.toMatchObject({
    name: 'TavroShieldBlockedError',
    code
  })
})
it('allows advisory DNS and IPv6 warnings once the standard kill switch pins egress', async () => {
  diagnostics('warn', 'warn')
  vi.spyOn(transport, 'nodeProxyFetch').mockResolvedValue(snapshot())
  await expect(strictLaunch()).rejects.toThrow('Listener reached')
})
it.each(['timeout', 'http', 'json'])(
  'classifies probe failure %s without starting the listener',
  async (kind) => {
    diagnostics('ok', 'ok')
    vi.spyOn(transport, 'nodeProxyFetch').mockImplementation(async () => {
      if (kind === 'timeout') {
        throw new DOMException('timeout', 'TimeoutError')
      }
      return kind === 'http' ? new Response(null, { status: 503 }) : new Response('bad')
    })
    await expect(strictLaunch()).rejects.toMatchObject({
      name: 'TavroShieldBlockedError',
      code: 'SHIELD_EXIT_PROBE_FAILED'
    })
  }
)
it('separates accounts, nodes and ports and invalidates a failed forced refresh', async () => {
  diagnostics('ok', 'ok')
  let asn = 'AS1'
  const fetch = vi.spyOn(transport, 'nodeProxyFetch').mockImplementation(async () => snapshot(asn))
  const read = async (accountId: string, nodeId: string, port = 1080, forceRefresh = false) =>
    (
      await probeShieldExit(`socks5://127.0.0.1:${port}`, undefined, {
        accountId,
        nodeId,
        forceRefresh
      })
    ).current.asn
  expect(await read('a', 'one')).toBe('AS1')
  asn = 'AS2'
  expect(await read('a', 'one')).toBe('AS1')
  expect(await read('b', 'one')).toBe('AS2')
  expect(await read('a', 'two')).toBe('AS2')
  asn = 'AS3'
  expect(await read('a', 'two', 1081)).toBe('AS3')
  asn = 'AS4'
  expect(await read('a', 'two', 1081, true)).toBe('AS4')
  fetch
    .mockRejectedValueOnce(new Error('offline'))
    .mockRejectedValueOnce(new Error('offline'))
    .mockRejectedValueOnce(new Error('offline'))
  await expect(read('a', 'two', 1081, true)).rejects.toBeInstanceOf(TavroShieldBlockedError)
  asn = 'AS5'
  expect(await read('a', 'two', 1081)).toBe('AS5')
})
it('refuses unavailable strict and account channels before bypass rules', () => {
  const settings = { ...DEFAULT_MANAGED_NETWORK_SETTINGS, strictProxy: true, proxyUrl: '' }
  const routing = new ManagedNetworkRouting(
    () => settings,
    () => false,
    () => false,
    () => []
  )
  expect(() => routing.proxyFor('executor', 'localhost')).toThrow(TavroShieldBlockedError)
  const ready = new ManagedNetworkRouting(
    () => settings,
    () => true,
    () => false,
    () => []
  )
  expect(() => ready.proxyFor('executor', 'example.org')).toThrow(TavroShieldBlockedError)
  expect(() => ready.proxyFor('claude', '192.168.0.1')).toThrow(TavroShieldBlockedError)
  expect(() => ready.proxyFor('claude', 'localhost')).toThrow(TavroShieldBlockedError)
  const closed = new ManagedNetworkRouting(
    () => DEFAULT_MANAGED_NETWORK_SETTINGS,
    () => true,
    () => true,
    () => []
  )
  const config = {
    version: 1 as const,
    defaultServer: {
      host: '127.0.0.1',
      protocol: 'http' as const,
      port: 8080,
      username: '',
      password: ''
    },
    overrides: {},
    proxyDnsViaSocks: false
  }
  expect(() =>
    closed.proxyFor('executor', 'example.org', { config, accountId: 'a', accounts: [{ id: 'a' }] })
  ).toThrow(TavroShieldBlockedError)
})
it('falls back to secondary exit probe source when primary returns 429', async () => {
  diagnostics('ok', 'ok')
  const fetch = vi
    .spyOn(transport, 'nodeProxyFetch')
    .mockResolvedValueOnce(new Response('rate limited', { status: 429 }))
    .mockResolvedValueOnce(
      Response.json({
        status: 'success',
        query: '40.233.7.32',
        countryCode: 'MX',
        city: 'Monterrey',
        isp: 'Oracle Corporation',
        org: 'Oracle Cloud Infrastructure',
        as: 'AS31898 Oracle Corporation',
        timezone: 'America/Monterrey',
        hosting: true,
        proxy: false
      })
    )
  const probed = await probeShieldExit('socks5h://127.0.0.1:7890', undefined, {
    nodeId: 'fallback-test',
    forceRefresh: true
  })
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(probed.current).toMatchObject({
    ip: '40.233.7.32',
    country: 'MX',
    city: 'Monterrey',
    asn: 'AS31898',
    isp: 'Oracle Corporation',
    timezone: 'America/Monterrey',
    hosting: true,
    proxy: false
  })
})
it('marks local mixed proxy online and all 4 health checks green in standard mode', async () => {
  diagnostics('warn', 'warn')
  vi.spyOn(seatbelt, 'isSeatbeltAvailable').mockReturnValue(true)
  vi.spyOn(tcpProbe, 'probeTcpProxyEndpoint').mockResolvedValue({ reachable: true, latencyMs: 4 })
  vi.spyOn(transport, 'nodeProxyFetch').mockImplementation(async () =>
    Response.json({
      ip: '40.233.7.32',
      country: 'MX',
      city: 'Ciudad Apodaca',
      org: 'AS31898 Oracle Corporation',
      timezone: 'America/Monterrey'
    })
  )
  const settings = {
    ...DEFAULT_SHIELD_SETTINGS,
    enabled: true,
    isolationTier: 'seatbelt-standard' as const,
    killSwitchEnabled: true,
    blockOnExitDrift: true,
    nodes: [
      {
        id: 'local-7890',
        name: '本机代理 (127.0.0.1:7890)',
        protocol: 'socks5' as const,
        host: '127.0.0.1',
        port: 7890
      }
    ]
  }
  const nodeResult = await testShieldProxyNode(settings, 'local-7890')
  expect(nodeResult).toMatchObject({
    ok: true,
    nodeId: 'local-7890',
    exitIp: '40.233.7.32',
    country: 'MX'
  })
  expect(typeof nodeResult.latencyMs).toBe('number')

  const healthSnap = await runShieldHealthProbe('/tmp/shield-test', {
    settings,
    forceRefresh: true
  })
  expect(healthSnap).toMatchObject({
    exitIp: '40.233.7.32',
    country: 'MX',
    seatbeltAvailable: true,
    killSwitchReady: true,
    dnsLeak: false,
    ipv6Leak: false,
    driftDetected: false
  })
})
