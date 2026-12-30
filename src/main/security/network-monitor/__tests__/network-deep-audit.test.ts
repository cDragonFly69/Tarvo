import { createServer, type Server } from 'node:http'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_MANAGED_NETWORK_SETTINGS,
  type ManagedNetworkSettings
} from '../../../../shared/network/managed-network'
import type { nodeProxyFetch } from '../../../network/node-proxy-fetch'
import { evaluateNetworkDeepAudit } from '../network-deep-audit-evaluator'
import {
  computeJa4t,
  inferTcpSynOs,
  parseCloudflareTrace,
  parsePeetObserverPayload,
  parseProxyHeaders,
  parseStunMappedIpv4
} from '../network-deep-audit-parsers'
import { runNetworkDeepAudit } from '../network-deep-audit'
import {
  normalizeStrictLocalProxyOrigin,
  optimizeNetworkFromDeepAudit
} from '../network-deep-audit-optimizer'
import {
  findFastestSafeProxyNode,
  isSafeAiCandidateNodeName
} from '../proxy-controller-node-benchmark'

const servers: Server[] = []

afterEach(async () => {
  await Promise.all(
    servers.splice(0).map(
      (server) =>
        new Promise<void>((resolve) => {
          server.close(() => resolve())
        })
    )
  )
  vi.restoreAllMocks()
})

describe('network-deep-audit-parsers', () => {
  it('computes exact CleanIP-parity JA4T and classifies Linux, Windows, and macOS TCP stacks', () => {
    const linuxSyn = {
      ttl: 51,
      window: 42340,
      mss: 1460,
      window_scale: 12,
      options: ['mss', 'sackOK', 'timestamp', 'nop', 'wscale']
    }
    expect(computeJa4t(linuxSyn)).toBe('42340_2-4-8-1-3_1460_12')
    expect(inferTcpSynOs(linuxSyn)).toBe('linux')

    const windowsSyn = {
      ttl: 109,
      window: 64240,
      mss: 1460,
      window_scale: 8,
      options: ['mss', 'nop', 'wscale', 'nop', 'nop', 'sackOK']
    }
    expect(computeJa4t(windowsSyn)).toBe('64240_2-1-3-1-1-4_1460_8')
    expect(inferTcpSynOs(windowsSyn)).toBe('windows')

    const macSyn = {
      ttl: 54,
      window: 65535,
      mss: 1460,
      window_scale: 6,
      options: ['mss', 'nop', 'wscale', 'nop', 'nop', 'timestamp', 'sackOK', 'eol']
    }
    expect(computeJa4t(macSyn)).toBe('65535_2-1-3-1-1-8-4-0_1460_6')
    expect(inferTcpSynOs(macSyn)).toBe('macos')
  })

  it('parses tls.peet.ws payload including tcp_syn, timing gap, and proxy headers', () => {
    const parsed = parsePeetObserverPayload({
      ip: '80.174.61.71:10195',
      http1: {
        headers: [
          'Host: tls.peet.ws',
          'User-Agent: Mozilla/5.0',
          'Via: 1.1 squid-proxy',
          'X-Forwarded-For: 1.2.3.4'
        ]
      },
      tcpip: {
        tcp_syn: {
          ttl: 53,
          window: 42340,
          mss: 1460,
          window_scale: 12,
          options: ['mss', 'sackOK', 'timestamp', 'nop', 'wscale']
        },
        p0f: '4:53+11:0:1460:42340,12:mss,sok,ts,nop,ws:df,id+:0'
      },
      timing: {
        tcp_handshake_rtt_ms: 141.2,
        tls_rtt_ms: 447.4,
        proxy_suspected: true
      }
    })
    expect(parsed).not.toBeNull()
    expect(parsed?.ip).toBe('80.174.61.71')
    expect(parsed?.tcpStack).toMatchObject({
      available: true,
      synOs: 'linux',
      ttl: 53,
      initialTtl: 64,
      hops: 11,
      mss: 1460,
      mtu: 1500,
      ja4t: '42340_2-4-8-1-3_1460_12',
      isWindowsRelay: false,
      lowMss: false
    })
    expect(parsed?.latencyGap).toMatchObject({
      available: true,
      clientRttMs: 447,
      observerRttMs: 141,
      gapMs: 306,
      proxySuspected: true,
      highRelayOverhead: true
    })
    expect(parsed?.proxyHeaders).toMatchObject({
      available: true,
      via: '1.1 squid-proxy',
      forwarded: null,
      xForwardedFor: '1.2.3.4',
      leaked: true
    })

    const cleanHeaders = parseProxyHeaders(['Host: tls.peet.ws', 'User-Agent: Mozilla/5.0'])
    expect(cleanHeaders.leaked).toBe(false)
    expect(cleanHeaders.via).toBeNull()
  })

  it('parses Cloudflare trace and RFC 5389 STUN XOR-MAPPED-ADDRESS IPv4', () => {
    const trace = parseCloudflareTrace(
      'fl=12f939\nh=claude.ai\nip=80.174.61.71\ncolo=LAX\nloc=US\nhttp=http/1.1\ntls=TLSv1.3\n'
    )
    expect(trace).toEqual({
      ip: '80.174.61.71',
      countryCode: 'US',
      colo: 'LAX',
      httpVersion: 'http/1.1',
      tlsVersion: 'TLSv1.3'
    })

    // Build RFC 5389 Binding Response with XOR-MAPPED-ADDRESS = 80.174.61.71
    const buf = Buffer.alloc(32)
    buf.writeUInt16BE(0x0101, 0)
    buf.writeUInt16BE(12, 2)
    buf.writeUInt32BE(0x2112a442, 4)
    buf.writeUInt16BE(0x0020, 20)
    buf.writeUInt16BE(8, 22)
    buf[24] = 0x00
    buf[25] = 0x01 // IPv4
    buf.writeUInt16BE(28821 ^ 0x2112, 26)
    const cookie = [0x21, 0x12, 0xa4, 0x42]
    const rawIp = [80, 174, 61, 71]
    for (let i = 0; i < 4; i += 1) {
      buf[28 + i] = rawIp[i]! ^ cookie[i]!
    }
    expect(parseStunMappedIpv4(buf)).toBe('80.174.61.71')
  })

  it('flags UDP bypass leak, AI split exit, IPv6 bypass, and OS mismatch accurately', () => {
    const report = evaluateNetworkDeepAudit({
      checkedAt: 1_760_000_000_000,
      localPlatform: 'darwin',
      proxyUrl: 'http://127.0.0.1:1082',
      primaryCountryCode: 'US',
      endpoints: [
        { id: 'observer', label: 'TCP/TLS 观测点', ip: '80.174.61.71', latencyMs: 420 },
        { id: 'ipv4', label: 'IPv4 回显', ip: '80.174.61.71', latencyMs: 320 },
        {
          id: 'cloudflare',
          label: 'Cloudflare 边缘',
          ip: '80.174.61.71',
          countryCode: 'US',
          colo: 'LAX',
          latencyMs: 280
        }
      ],
      ipv6: {
        reachable: true,
        ip: '240e:1234::1',
        localPublicAddresses: ['en0: 240e:1234::1'],
        bypassDetected: true
      },
      proxyHeaders: {
        available: true,
        via: null,
        forwarded: null,
        xForwardedFor: null,
        otherDetected: [],
        leaked: false
      },
      tcpStack: {
        available: true,
        synOs: 'windows',
        ttl: 109,
        initialTtl: 128,
        hops: 19,
        mss: 1460,
        mtu: 1500,
        windowSize: 64240,
        windowScale: 8,
        ja4t: '64240_2-1-3-1-1-4_1460_8',
        p0f: null,
        isWindowsRelay: true,
        lowMss: false
      },
      latencyGap: {
        available: true,
        clientRttMs: 450,
        observerRttMs: 140,
        gapMs: 310,
        proxySuspected: true,
        highRelayOverhead: true
      },
      aiPlatforms: [
        {
          host: 'claude.ai',
          label: 'claude.ai',
          ip: '80.174.61.71',
          countryCode: 'US',
          colo: 'LAX',
          latencyMs: 300,
          reachable: true
        },
        {
          host: 'api.anthropic.com',
          label: 'api.anthropic.com',
          ip: '198.51.100.2',
          countryCode: 'HK',
          colo: 'HKG',
          latencyMs: 120,
          reachable: true
        },
        {
          host: 'chatgpt.com',
          label: 'chatgpt.com',
          ip: '80.174.61.71',
          countryCode: 'US',
          colo: 'LAX',
          latencyMs: 290,
          reachable: true
        },
        {
          host: 'api.openai.com',
          label: 'api.openai.com',
          ip: '80.174.61.71',
          countryCode: 'US',
          colo: 'LAX',
          latencyMs: 280,
          reachable: true
        }
      ],
      quicUdp: {
        quicDisabledInApp: false,
        webrtcNonProxiedUdpDisabled: false,
        udpReachable: true,
        udpSourceIp: '114.114.114.114',
        tcpSourceIp: '80.174.61.71',
        http3Observed: false
      },
      proxyControllerAvailable: true,
      proxyAutoSwitchActive: true,
      currentProxyNode: 'US-Win-01',
      strictProxyEnabled: false,
      claudeGuardEnabled: false,
      encryptedDnsEnabled: false,
      telemetryBlockEnabled: false
    })

    expect(report.endpointsConsistent).toBe(true)
    expect(report.tcpStack.osMismatch).toBe(true)
    expect(report.quicUdp.udpBypassLeak).toBe(true)
    expect(report.items.find((i) => i.id === 'ipv6-egress')?.status).toBe('error')
    expect(report.items.find((i) => i.id === 'ipv6-egress')?.manualCommand).toBe(
      'sudo networksetup -setv6off "Wi-Fi"'
    )
    expect(report.items.find((i) => i.id === 'ai-platforms')?.status).toBe('error')
    expect(report.items.find((i) => i.id === 'quic-udp')?.status).toBe('error')
    expect(report.items.find((i) => i.id === 'tcp-stack')?.recommendedActions).toEqual([
      'select-fastest-node',
      'l3-vpn-guidance'
    ])
    expect(report.autoFixableCount).toBeGreaterThanOrEqual(5)
  })
})

describe('runNetworkDeepAudit orchestration & optimizer', () => {
  it('runs all 7 diagnostic probes concurrently and returns a complete CleanIP-parity report', async () => {
    const fetchMock: typeof nodeProxyFetch = vi.fn(async (input) => {
      const url = typeof input === 'string' ? input : input.toString()
      if (url.includes('tls.peet.ws')) {
        return new Response(
          JSON.stringify({
            ip: '80.174.61.71:12345',
            http1: { headers: ['Host: tls.peet.ws', 'User-Agent: Mozilla/5.0'] },
            tcpip: {
              tcp_syn: {
                ttl: 53,
                window: 42340,
                mss: 1460,
                window_scale: 12,
                options: ['mss', 'sackOK', 'timestamp', 'nop', 'wscale']
              }
            },
            timing: {
              tcp_handshake_rtt_ms: 141,
              tls_rtt_ms: 447,
              proxy_suspected: true
            }
          }),
          { status: 200 }
        )
      }
      if (url.includes('api.ipify.org')) {
        return new Response(JSON.stringify({ ip: '80.174.61.71' }), { status: 200 })
      }
      if (url.includes('/cdn-cgi/trace')) {
        return new Response('ip=80.174.61.71\nloc=US\ncolo=LAX\nhttp=http/1.1\n', { status: 200 })
      }
      return new Response('', { status: 500 })
    })

    const report = await runNetworkDeepAudit({
      proxyUrl: 'http://127.0.0.1:1082',
      platform: 'darwin',
      strictProxyEnabled: true,
      claudeGuardEnabled: true,
      encryptedDnsEnabled: true,
      telemetryBlockEnabled: true,
      quicDisabledInApp: true,
      webrtcNonProxiedUdpDisabled: true,
      fetchImpl: fetchMock,
      probeDirectIpv6: async () => ({ reachable: false, ip: null }),
      probeUdpStun: async () => ({ reachable: false, ip: null }),
      readLocalIpv6: () => []
    })

    expect(report.endpointsConsistent).toBe(true)
    expect(report.endpoints).toHaveLength(3)
    expect(report.aiPlatforms).toHaveLength(4)
    expect(report.aiPlatforms.every((p) => p.consistentWithPrimary && !p.restrictedRegion)).toBe(
      true
    )
    expect(report.ipv6.bypassDetected).toBe(false)
    expect(report.proxyHeaders.leaked).toBe(false)
    expect(report.tcpStack.ja4t).toBe('42340_2-4-8-1-3_1460_12')
    expect(report.latencyGap.gapMs).toBe(306)
    expect(report.quicUdp.udpBypassLeak).toBe(false)
  })

  it('normalizes local proxy origin and optimizes settings + fastest safe node + re-audits', async () => {
    expect(normalizeStrictLocalProxyOrigin('127.0.0.1:1082')).toBe('http://127.0.0.1:1082')
    expect(normalizeStrictLocalProxyOrigin('http://localhost:7890')).toBe('http://127.0.0.1:7890')
    expect(normalizeStrictLocalProxyOrigin('socks5h://127.0.0.1:1080')).toBeNull()

    expect(isSafeAiCandidateNodeName('US-LosAngeles-01')).toBe(true)
    expect(isSafeAiCandidateNodeName('香港 HK-01')).toBe(false)
    expect(isSafeAiCandidateNodeName('剩余流量：120GB')).toBe(false)
    expect(isSafeAiCandidateNodeName('DIRECT')).toBe(false)

    let savedSettings: ManagedNetworkSettings = {
      ...DEFAULT_MANAGED_NETWORK_SETTINGS,
      strictProxy: false,
      proxyUrl: '',
      claudeProxy: { mode: 'direct', url: '' },
      claudeProcessGuard: false,
      claudeTelemetryBlock: false,
      claudeEncryptedDnsFallback: false,
      claudeIpLockPolicy: 'off'
    }
    let auditCalls = 0
    const pinProxyNode = vi.fn(async (req?: { node?: string; groupName?: string }) => ({
      state: {
        available: true,
        groupName: req?.groupName ?? 'PROXY',
        isAutoSwitch: false,
        currentNode: req?.node ?? 'US-Fast-02',
        candidateNodes: ['US-Win-01', 'US-Fast-02'],
        isPinned: true
      },
      changed: true
    }))
    const disconnectClaudeConnections = vi.fn()
    const trustClaudeEgress = vi.fn(async () => {})
    const refreshMonitorEgress = vi.fn(async () => {})

    const result = await optimizeNetworkFromDeepAudit({
      runAudit: async () => {
        auditCalls += 1
        return evaluateNetworkDeepAudit({
          checkedAt: 1_760_000_000_000 + auditCalls,
          localPlatform: 'darwin',
          proxyUrl: 'http://127.0.0.1:1082',
          primaryCountryCode: 'US',
          endpoints: [
            { id: 'observer', label: 'TCP/TLS 观测点', ip: '80.174.61.71', latencyMs: 420 },
            { id: 'ipv4', label: 'IPv4 回显', ip: '80.174.61.71', latencyMs: 320 },
            {
              id: 'cloudflare',
              label: 'Cloudflare 边缘',
              ip: '80.174.61.71',
              countryCode: 'US',
              colo: 'LAX',
              latencyMs: 280
            }
          ],
          ipv6: { reachable: false, ip: null, localPublicAddresses: [], bypassDetected: false },
          proxyHeaders: {
            available: true,
            via: null,
            forwarded: null,
            xForwardedFor: null,
            otherDetected: [],
            leaked: false
          },
          tcpStack: {
            available: true,
            synOs: auditCalls === 1 ? 'windows' : 'linux',
            ttl: auditCalls === 1 ? 109 : 53,
            initialTtl: auditCalls === 1 ? 128 : 64,
            hops: auditCalls === 1 ? 19 : 11,
            mss: 1460,
            mtu: 1500,
            windowSize: 42340,
            windowScale: 12,
            ja4t: '42340_2-4-8-1-3_1460_12',
            p0f: null,
            isWindowsRelay: auditCalls === 1,
            lowMss: false
          },
          latencyGap: {
            available: true,
            clientRttMs: auditCalls === 1 ? 450 : 210,
            observerRttMs: 140,
            gapMs: auditCalls === 1 ? 310 : 70,
            proxySuspected: auditCalls === 1,
            highRelayOverhead: auditCalls === 1
          },
          aiPlatforms: [
            {
              host: 'claude.ai',
              label: 'claude.ai',
              ip: '80.174.61.71',
              countryCode: 'US',
              colo: 'LAX',
              latencyMs: 200,
              reachable: true
            }
          ],
          quicUdp: {
            quicDisabledInApp: auditCalls > 1,
            webrtcNonProxiedUdpDisabled: auditCalls > 1,
            udpReachable: false,
            udpSourceIp: null,
            tcpSourceIp: '80.174.61.71',
            http3Observed: false
          },
          proxyControllerAvailable: true,
          proxyAutoSwitchActive: auditCalls === 1,
          currentProxyNode: auditCalls === 1 ? 'US-Win-01' : 'US-Fast-02',
          strictProxyEnabled: savedSettings.strictProxy,
          claudeGuardEnabled: savedSettings.claudeProcessGuard,
          encryptedDnsEnabled: savedSettings.claudeEncryptedDnsFallback === true,
          telemetryBlockEnabled: savedSettings.claudeTelemetryBlock
        })
      },
      getManagedNetworkState: () => ({
        settings: savedSettings,
        revision: 1,
        protectionActive: false
      }),
      saveManagedNetworkSettings: async ({ settings }) => {
        savedSettings = settings
        return { settings, revision: 2, protectionActive: false }
      },
      getProxyControllerState: async () => ({
        available: true,
        groupName: 'PROXY',
        isAutoSwitch: true,
        currentNode: 'US-Win-01',
        candidateNodes: ['US-Win-01', 'US-Fast-02'],
        isPinned: false
      }),
      findFastestSafeNode: async () => ({
        groupName: 'PROXY',
        currentNode: 'US-Win-01',
        currentLatencyMs: 390,
        bestNode: 'US-Fast-02',
        bestLatencyMs: 165,
        testedCount: 2
      }),
      pinProxyNode,
      disconnectClaudeConnections,
      trustClaudeEgress,
      refreshMonitorEgress
    })

    expect(savedSettings.strictProxy).toBe(true)
    expect(savedSettings.proxyUrl).toBe('http://127.0.0.1:1082')
    expect(savedSettings.claudeProcessGuard).toBe(true)
    expect(savedSettings.claudeTelemetryBlock).toBe(true)
    expect(savedSettings.claudeEncryptedDnsFallback).toBe(true)
    expect(savedSettings.claudeIpLockPolicy).toBe('strict-ip')
    expect(result.requiresRestartForQuic).toBe(true)
    expect(result.switchedNode).toEqual({ from: 'US-Win-01', to: 'US-Fast-02', latencyMs: 165 })
    expect(pinProxyNode).toHaveBeenCalledWith({ node: 'US-Fast-02', groupName: 'PROXY' })
    expect(disconnectClaudeConnections).toHaveBeenCalledWith('DEEP_AUDIT_OPTIMIZED_NODE')
    expect(refreshMonitorEgress).toHaveBeenCalledTimes(1)
    expect(trustClaudeEgress).toHaveBeenCalledTimes(1)
    expect(auditCalls).toBe(2)
    expect(result.manualItems).toContainEqual({ action: 'l3-vpn-guidance' })
  })

  it('ProxyControllerClient.findFastestSafeNode filters restricted regions and picks lowest latency', async () => {
    const server = createServer((req, res) => {
      if (req.url === '/proxies') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(
          JSON.stringify({
            proxies: {
              PROXY: {
                name: 'PROXY',
                type: 'Selector',
                now: 'US-Slow',
                all: ['DIRECT', 'HK-Fast', '剩余流量：99GB', 'US-Slow', 'US-Fast', 'JP-Mid']
              },
              'HK-Fast': { name: 'HK-Fast', type: 'Shadowsocks' },
              'US-Slow': { name: 'US-Slow', type: 'VLESS' },
              'US-Fast': { name: 'US-Fast', type: 'VLESS' },
              'JP-Mid': { name: 'JP-Mid', type: 'Trojan' }
            }
          })
        )
        return
      }
      if (req.url?.startsWith('/proxies/US-Slow/delay')) {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ delay: 420 }))
        return
      }
      if (req.url?.startsWith('/proxies/US-Fast/delay')) {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ delay: 135 }))
        return
      }
      if (req.url?.startsWith('/proxies/JP-Mid/delay')) {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ delay: 210 }))
        return
      }
      res.writeHead(404)
      res.end()
    })
    servers.push(server)
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()))
    const addr = server.address()
    if (!addr || typeof addr === 'string') {
      throw new Error('Expected TCP port')
    }

    const best = await findFastestSafeProxyNode({
      endpoints: [{ url: `http://127.0.0.1:${addr.port}` }]
    })
    expect(best).toEqual({
      groupName: 'PROXY',
      currentNode: 'US-Slow',
      currentLatencyMs: 420,
      bestNode: 'US-Fast',
      bestLatencyMs: 135,
      testedCount: 3
    })
  })

  it('skips stale unreachable saved proxyUrl (7890) and locks onto live reachable proxy (1082)', async () => {
    let savedSettings: ManagedNetworkSettings = {
      ...DEFAULT_MANAGED_NETWORK_SETTINGS,
      strictProxy: false,
      proxyUrl: 'http://127.0.0.1:7890',
      claudeProxy: { mode: 'auto', url: 'http://127.0.0.1:7890' }
    }
    const baseReport = evaluateNetworkDeepAudit({
      checkedAt: 1_760_000_000_000,
      localPlatform: 'darwin',
      proxyUrl: 'http://127.0.0.1:1082',
      primaryCountryCode: 'US',
      endpoints: [
        { id: 'observer', label: 'TCP/TLS 观测点', ip: '80.174.61.71', latencyMs: 300 },
        { id: 'ipv4', label: 'IPv4 回显', ip: '80.174.61.71', latencyMs: 280 },
        {
          id: 'cloudflare',
          label: 'Cloudflare 边缘',
          ip: '80.174.61.71',
          countryCode: 'US',
          colo: 'LAX',
          latencyMs: 250
        }
      ],
      ipv6: { reachable: false, ip: null, localPublicAddresses: [], bypassDetected: false },
      proxyHeaders: {
        available: true,
        via: null,
        forwarded: null,
        xForwardedFor: null,
        otherDetected: [],
        leaked: false
      },
      tcpStack: {
        available: true,
        synOs: 'linux',
        ttl: 53,
        initialTtl: 64,
        hops: 11,
        mss: 1460,
        mtu: 1500,
        windowSize: 42340,
        windowScale: 12,
        ja4t: '42340_2-4-8-1-3_1460_12',
        p0f: null,
        isWindowsRelay: false,
        lowMss: false
      },
      latencyGap: {
        available: true,
        clientRttMs: 220,
        observerRttMs: 140,
        gapMs: 80,
        proxySuspected: false,
        highRelayOverhead: false
      },
      aiPlatforms: [
        {
          host: 'claude.ai',
          label: 'claude.ai',
          ip: '80.174.61.71',
          countryCode: 'US',
          colo: 'LAX',
          latencyMs: 200,
          reachable: true
        }
      ],
      quicUdp: {
        quicDisabledInApp: true,
        webrtcNonProxiedUdpDisabled: true,
        udpReachable: false,
        udpSourceIp: null,
        tcpSourceIp: '80.174.61.71',
        http3Observed: false
      },
      proxyControllerAvailable: false,
      proxyAutoSwitchActive: false,
      strictProxyEnabled: false,
      claudeGuardEnabled: true,
      encryptedDnsEnabled: true,
      telemetryBlockEnabled: true
    })

    const res = await optimizeNetworkFromDeepAudit({
      runAudit: async () => baseReport,
      getManagedNetworkState: () => ({
        settings: savedSettings,
        revision: 1,
        protectionActive: false
      }),
      saveManagedNetworkSettings: async ({ settings }) => {
        savedSettings = settings
        return { settings, revision: 2, protectionActive: false }
      },
      probeLocalProxyUrl: async () => 'http://127.0.0.1:1082',
      isProxyReachable: async (url) => url === 'http://127.0.0.1:1082'
    })

    expect(savedSettings.strictProxy).toBe(true)
    expect(savedSettings.proxyUrl).toBe('http://127.0.0.1:1082')
    expect(savedSettings.claudeProxy.url).toBe('http://127.0.0.1:1082')
    expect(
      res.applied.some((s) => s.action === 'enable-strict-proxy' && s.detail.includes('1082'))
    ).toBe(true)

    // When NO proxy is reachable, never lock strictProxy onto a dead port.
    let deadSettings: ManagedNetworkSettings = {
      ...DEFAULT_MANAGED_NETWORK_SETTINGS,
      strictProxy: false,
      proxyUrl: 'http://127.0.0.1:7890'
    }
    const deadRes = await optimizeNetworkFromDeepAudit({
      runAudit: async () => ({ ...baseReport, proxyUrl: null }),
      getManagedNetworkState: () => ({
        settings: deadSettings,
        revision: 1,
        protectionActive: false
      }),
      saveManagedNetworkSettings: async ({ settings }) => {
        deadSettings = settings
        return { settings, revision: 2, protectionActive: false }
      },
      probeLocalProxyUrl: async () => 'http://127.0.0.1:7890',
      isProxyReachable: async () => false
    })
    expect(deadSettings.strictProxy).toBe(false)
    expect(deadRes.skipped.some((s) => s.action === 'enable-strict-proxy')).toBe(true)
  })
})
