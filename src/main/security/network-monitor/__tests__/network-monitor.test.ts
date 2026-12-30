import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { afterEach, describe, expect, it } from 'vitest'
import {
  extractRootDomain,
  groupConnectionsByRootDomain
} from '../../../../shared/security/network-root-domain'
import { ManagedConnectionTrafficRecorder } from '../../../network/managed/network-connection-traffic'
import { CAPTURE_CHANNELS } from '../../../network/managed/capture-channels'
import type { ManagedConnection } from '../../../network/managed/network-forwarding'
import { buildNetworkEgress, classifyExitKind } from '../network-egress-grade'
import { EgressStabilityTracker } from '../network-egress-stability'
import { identifyProxyClient, resolveProxyClientName } from '../proxy-client-detect'
import { NetworkTelemetry, isBareAddressDomain } from '../network-telemetry'
import { NetworkMonitorService } from '../network-monitor-service'
import { activityBucketsFromSamples } from '../network-activity'
import {
  getOrCreateNetworkMonitorService,
  resetNetworkMonitorTapForTests
} from '../network-monitor-tap'
import { providerForHost, providerTrafficDomain } from '../provider-domain'

afterEach(() => {
  delete process.env.TAVRO_TEST_MONITOR_FORCE
})

describe('network egress grading', () => {
  it('recognises residential ISP as A and cloud hosting as C', () => {
    const residential = buildNetworkEgress({
      ip: '91.245.92.38',
      countryCode: 'US',
      org: 'Comcast Cable Communications'
    })
    expect(residential).toEqual({
      ip: '91.245.92.38',
      countryCode: 'US',
      countryName: '美国',
      ipTypeLabel: '原生住宅',
      grade: 'A',
      org: 'Comcast Cable Communications'
    })
    const cloud = buildNetworkEgress({
      ip: '203.0.113.9',
      countryCode: 'jp',
      org: 'Amazon AWS Data Center',
      hosting: true
    })
    expect(cloud?.grade).toBe('C')
    expect(cloud?.countryName).toBe('日本')
    expect(cloud?.ipTypeLabel).toBe('机房')
  })

  it('falls back to unknown type when signals are thin and rejects missing ip', () => {
    expect(classifyExitKind({ org: 'Some Local Provider' })).toBe('unknown')
    expect(buildNetworkEgress({ ip: '91.245.92.38', countryCode: 'US' })).toMatchObject({
      ipTypeLabel: '未知类型',
      grade: 'C'
    })
    expect(buildNetworkEgress({ ip: '', countryCode: 'US' })).toBeNull()
  })
})

describe('proxy client detection', () => {
  it('parses Windows tasklist CSV rows safely and degrades on unsupported platforms', async () => {
    const { listProxyClientProcessNames, parseWindowsTasklistCsv } =
      await import('../proxy-client-detect')
    expect(parseWindowsTasklistCsv('"FlClash.exe","1453","Console","1","120,000 K"')).toEqual([
      'FlClash.exe'
    ])
    expect(parseWindowsTasklistCsv('"INFO: No tasks are running"')).toEqual([])
    await expect(listProxyClientProcessNames('aix')).resolves.toEqual([])
  })

  it('matches known clients and falls back to direct connection', () => {
    expect(identifyProxyClient(['/Applications/FlClash.app/Contents/MacOS/FlClash'])).toBe(
      'FlClash'
    )
    expect(identifyProxyClient(['Clash Verge'])).toBe('Clash Verge')
    expect(identifyProxyClient(['surge-bin'])).toBe('Surge')
    expect(resolveProxyClientName([], [])).toBe('系统直连')
    expect(
      resolveProxyClientName(
        ['mihomo'],
        [{ host: '127.0.0.1', port: 7890, protocol: 'socks5', source: 'scutil' }]
      )
    ).toBe('Mihomo')
  })
})

describe('agent traffic telemetry', () => {
  it('accumulates bytes, blocked and direct counts per agent', () => {
    const t = new NetworkTelemetry()
    t.record({
      agent: 'claude',
      domain: 'api.anthropic.com',
      routeType: 'direct',
      bytes: 2048,
      at: 1000
    })
    t.record({
      agent: 'claude',
      domain: 'api.anthropic.com',
      routeType: 'blocked',
      bytes: 0,
      at: 1000
    })
    t.record({
      agent: 'codex',
      domain: 'api.openai.com',
      routeType: 'direct',
      bytes: 1024,
      at: 1000
    })
    const snap = t.snapshot(2000)
    const claude = snap.agents.find((a) => a.agent === 'claude')!
    expect(claude.bytesTotal).toBe(2048)
    expect(claude.blockedCount).toBe(1)
    expect(claude.directCount).toBe(1)
    expect(snap.totals).toEqual({ blocked: 1, direct: 2 })
  })

  it('aggregates recent connections by domain+agent+route+country and caps the buffer', () => {
    const t = new NetworkTelemetry()
    for (let i = 0; i < 3; i += 1) {
      t.record({
        agent: 'claude',
        domain: 'API.Anthropic.com',
        routeType: 'direct',
        countryCode: 'us',
        at: 10 + i
      })
    }
    for (let i = 0; i < 60; i += 1) {
      t.record({
        agent: 'codex',
        domain: `d${i}.example.com`,
        routeType: 'direct',
        countryCode: 'US',
        at: 100 + i
      })
    }
    const snap = t.snapshot(1000)
    expect(snap.recentConnections.length).toBe(50)
    expect(snap.recentConnections[0].domain).toBe('d59.example.com')
    const fresh = new NetworkTelemetry()
    fresh.record({
      agent: 'claude',
      domain: 'api.anthropic.com',
      routeType: 'direct',
      countryCode: 'us',
      at: 1
    })
    fresh.record({
      agent: 'claude',
      domain: 'api.anthropic.com',
      routeType: 'direct',
      countryCode: 'US',
      at: 2
    })
    expect(fresh.snapshot(3).recentConnections[0]).toMatchObject({
      domain: 'api.anthropic.com',
      agent: 'claude',
      routeType: 'direct',
      countryCode: 'US',
      count: 2,
      lastSeenAt: 2,
      bytesTotal: 0,
      latencyMs: null,
      isNaturallyDirect: false,
      sourceLabel: 'Claude'
    })
    expect(fresh.snapshot(3).recentConnections[0].activityBuckets).toHaveLength(12)
  })

  it('filters bare address probe noise out of recent connections', () => {
    const t = new NetworkTelemetry()
    t.record({ agent: 'claude', domain: '1.1.1.1', routeType: 'direct', at: 1 })
    t.record({ agent: 'claude', domain: '8.8.8.8', routeType: 'direct', at: 2 })
    t.record({ agent: 'claude', domain: '172.217.119.4', routeType: 'direct', at: 3 })
    t.record({ agent: 'claude', domain: '2001:4860:4860::8888', routeType: 'direct', at: 4 })
    t.record({ agent: 'claude', domain: 'api.anthropic.com', routeType: 'direct', at: 5 })
    const domains = t.snapshot(10).recentConnections.map((c) => c.domain)
    expect(domains).toEqual(['api.anthropic.com'])
  })

  it('shows zero health segments when every recorded request was blocked', () => {
    const t = new NetworkTelemetry()
    t.record({ agent: 'codex', domain: 'api.openai.com', routeType: 'blocked', bytes: 0, at: 1000 })
    t.record({ agent: 'codex', domain: 'api.openai.com', routeType: 'blocked', bytes: 0, at: 1001 })
    expect(t.snapshot(2000).agents.find((a) => a.agent === 'codex')!.healthSegments).toBe(0)
  })

  it('computes health segments from connectivity and egress grade', () => {
    const t = new NetworkTelemetry()
    t.record({
      agent: 'claude',
      domain: 'api.anthropic.com',
      routeType: 'direct',
      bytes: 100,
      at: 5000
    })
    expect(t.snapshot(6000).agents.find((a) => a.agent === 'claude')!.healthSegments).toBe(1)
    t.setEgress({
      ip: '91.245.92.38',
      countryName: '美国',
      countryCode: 'US',
      ipTypeLabel: '原生住宅',
      grade: 'A'
    })
    t.record({
      agent: 'claude',
      domain: 'api.anthropic.com',
      routeType: 'direct',
      bytes: 100,
      at: 5100
    })
    expect(t.snapshot(6000).agents.find((a) => a.agent === 'claude')!.healthSegments).toBe(10)
    expect(
      t.snapshot(6000 + 5 * 60 * 1000 + 1).agents.find((a) => a.agent === 'claude')!.healthSegments
    ).toBe(0)
  })
})

describe('NetworkMonitorService', () => {
  it('uses transparent direct route when no proxy client is present', async () => {
    const service = new NetworkMonitorService({
      listProcessNames: async () => [],
      detectProxyCandidates: async () => [],
      fetchExitSignals: async () => null
    })
    const snap = await service.refresh()
    expect(snap.proxyClientName).toBe('系统直连')
    expect(snap.egress).toBeNull()
  })

  it('dedupes concurrent egress refreshes and maps provider domains', async () => {
    let probes = 0
    const service = new NetworkMonitorService({
      listProcessNames: async () => ['FlClash'],
      detectProxyCandidates: async () => [
        { host: '127.0.0.1', port: 7890, protocol: 'socks5', source: 'scutil' }
      ],
      fetchExitSignals: async () => {
        probes += 1
        return { ip: '91.245.92.38', countryCode: 'US', org: 'Comcast' }
      }
    })
    const [a, b] = await Promise.all([service.refreshEgress(), service.refreshEgress()])
    expect(probes).toBe(1)
    expect(a.egress?.grade).toBe('A')
    expect(b.proxyClientName).toBe('FlClash')
    service.recordTraffic({
      agent: 'claude',
      domain: providerTrafficDomain('claude'),
      routeType: 'direct',
      bytes: 512
    })
    expect(service.getSnapshot().recentConnections[0]).toMatchObject({
      domain: 'api.anthropic.com',
      countryCode: 'US'
    })
  })
})

describe('provider host attribution', async () => {
  it.each([
    ['aicode.googleapis.com', 'antigravity'],
    ['daily-cloudcode-pa.googleapis.com', 'antigravity'],
    ['cloudcode-pa.googleapis.com', 'antigravity'],
    ['generativelanguage.googleapis.com', 'antigravity'],
    ['us-central1-aiplatform.sandbox.googleapis.com', 'antigravity'],
    ['play.googleapis.com', 'antigravity'],
    ['www.googleapis.com', 'antigravity'],
    ['lh3.googleusercontent.com', 'antigravity'],
    ['api.anthropic.com', 'claude'],
    ['claude.ai', 'claude'],
    ['api.openai.com', 'codex'],
    ['chatgpt.com', 'codex'],
    ['auth.openai.com', 'codex'],
    ['api.x.ai', 'grok'],
    ['grok.com', 'grok'],
    ['api.cursor.sh', 'cursor'],
    ['api2.cursor.com', 'cursor'],
    ['api.deepseek.com', 'deepseek'],
    ['cdn.deepseek.com', 'deepseek']
  ] as const)('maps %s to %s', (host, agent) => {
    expect(providerForHost(host)).toBe(agent)
  })

  it('leaves unrelated hosts unattributed and refines untagged events while keeping session tags', () => {
    expect(providerForHost('registry.npmjs.org')).toBeNull()
    expect(providerForHost('notdeepseek.com')).toBeNull()
    const t = new NetworkTelemetry()
    t.record({ agent: 'other', domain: 'aicode.googleapis.com', routeType: 'proxied', at: 1 })
    t.record({
      agent: 'other',
      domain: 'daily-cloudcode-pa.googleapis.com',
      routeType: 'proxied',
      at: 2
    })
    t.record({ agent: 'other', domain: 'registry.npmjs.org', routeType: 'direct', at: 3 })
    t.record({ agent: 'claude', domain: 'api.deepseek.com', routeType: 'proxied', at: 4 })
    const snap = t.snapshot(5)
    const byDomain = Object.fromEntries(snap.recentConnections.map((c) => [c.domain, c.agent]))
    expect(byDomain).toEqual({
      'aicode.googleapis.com': 'antigravity',
      'daily-cloudcode-pa.googleapis.com': 'antigravity',
      'registry.npmjs.org': 'other',
      'api.deepseek.com': 'claude'
    })
  })
})

describe('recent connection country inheritance', () => {
  it('stamps proxied rows with the live exit country and backfills when the probe lands later', () => {
    const t = new NetworkTelemetry()
    t.record({ agent: 'antigravity', domain: 'aicode.googleapis.com', routeType: 'proxied', at: 1 })
    t.record({
      agent: 'antigravity',
      domain: 'daily-cloudcode-pa.googleapis.com',
      routeType: 'proxied',
      at: 2
    })
    expect(t.snapshot(3).recentConnections.every((c) => c.countryCode === '')).toBe(true)
    t.record({ agent: 'other', domain: 'registry.npmjs.org', routeType: 'direct', at: 3 })
    t.setEgress({
      ip: '91.245.92.38',
      countryName: '美国',
      countryCode: 'us',
      ipTypeLabel: '原生住宅',
      grade: 'A'
    })
    t.record({ agent: 'antigravity', domain: 'play.googleapis.com', routeType: 'proxied', at: 4 })
    const snap = t.snapshot(5)
    expect(snap.recentConnections.every((c) => c.countryCode === 'US')).toBe(true)
    expect(snap.recentConnections.find((c) => c.domain === 'aicode.googleapis.com')?.count).toBe(1)
  })

  it('keeps an explicit per-connection country over the exit country', () => {
    const t = new NetworkTelemetry()
    t.setEgress({
      ip: '91.245.92.38',
      countryName: '美国',
      countryCode: 'US',
      ipTypeLabel: '原生住宅',
      grade: 'A'
    })
    t.record({
      agent: 'codex',
      domain: 'api.openai.com',
      routeType: 'proxied',
      countryCode: 'JP',
      at: 1
    })
    expect(t.snapshot(2).recentConnections[0].countryCode).toBe('JP')
  })

  it('keeps incrementing count and bytes for inherited-country events without an explicit country', () => {
    const t = new NetworkTelemetry()
    t.setEgress({
      ip: '91.245.92.38',
      countryName: '美国',
      countryCode: 'US',
      ipTypeLabel: '原生住宅',
      grade: 'A'
    })
    const event = { agent: 'claude', domain: 'api.anthropic.com', routeType: 'proxied' as const }
    t.record({ ...event, at: 1 })
    expect(t.snapshot(2).recentConnections[0]).toMatchObject({ countryCode: 'US', count: 1 })
    t.record({ ...event, at: 2 })
    t.recordLiveBytes('claude', 'api.anthropic.com', 'proxied', 512, undefined, 3)
    t.record({ ...event, at: 4 })
    const snap = t.snapshot(5)
    expect(snap.recentConnections).toHaveLength(1)
    expect(snap.recentConnections[0]).toMatchObject({ countryCode: 'US', count: 3 })
    expect(snap.agents.find((a) => a.agent === 'claude')?.bytesTotal).toBe(512)
  })

  it('keeps rows with different explicit countries apart while merging unset rows', () => {
    const t = new NetworkTelemetry()
    t.setEgress({
      ip: '91.245.92.38',
      countryName: '美国',
      countryCode: 'US',
      ipTypeLabel: '原生住宅',
      grade: 'A'
    })
    const base = { agent: 'codex', domain: 'api.openai.com', routeType: 'proxied' as const }
    t.record({ ...base, countryCode: 'US', at: 1 })
    t.record({ ...base, countryCode: 'JP', at: 2 })
    t.record({ ...base, at: 3 })
    let snap = t.snapshot(4)
    const counts = (rows: typeof snap.recentConnections): Record<string, number> =>
      Object.fromEntries(rows.map((c) => [c.countryCode, c.count]))
    expect(snap.recentConnections).toHaveLength(2)
    expect(counts(snap.recentConnections)).toEqual({ US: 2, JP: 1 })
    t.record({ ...base, countryCode: 'JP', at: 5 })
    snap = t.snapshot(6)
    expect(snap.recentConnections).toHaveLength(2)
    expect(counts(snap.recentConnections)).toEqual({ US: 2, JP: 2 })
  })

  it('accumulates observed bytes per connection across live chunks and country backfill', () => {
    const t = new NetworkTelemetry()
    t.record({ agent: 'claude', domain: 'api.anthropic.com', routeType: 'proxied', at: 1 })
    expect(t.snapshot(2).recentConnections[0].bytesTotal).toBe(0)
    t.recordLiveBytes('claude', 'api.anthropic.com', 'proxied', 1024, undefined, 2)
    t.record({
      agent: 'claude',
      domain: 'api.anthropic.com',
      routeType: 'proxied',
      at: 3,
      bytes: 512
    })
    t.recordLiveBytes('claude', 'api.anthropic.com', 'proxied', 2048, undefined, 4)
    t.setEgress({
      ip: '91.245.92.38',
      countryName: '美国',
      countryCode: 'US',
      ipTypeLabel: '原生住宅',
      grade: 'A'
    })
    const snap = t.snapshot(5)
    expect(snap.recentConnections).toHaveLength(1)
    expect(snap.recentConnections[0]).toMatchObject({
      countryCode: 'US',
      count: 2,
      bytesTotal: 3584
    })
  })

  it('merges byte totals when country rows collapse into one', () => {
    const t = new NetworkTelemetry()
    t.setEgress({
      ip: '91.245.92.38',
      countryName: '美国',
      countryCode: 'US',
      ipTypeLabel: '原生住宅',
      grade: 'A'
    })
    const base = { agent: 'codex', domain: 'api.openai.com', routeType: 'proxied' as const }
    t.record({ ...base, countryCode: 'US', bytes: 100, at: 1 })
    t.record({ ...base, bytes: 50, at: 2 })
    t.record({ ...base, countryCode: 'US', bytes: 25, at: 3 })
    const snap = t.snapshot(4)
    expect(snap.recentConnections).toHaveLength(1)
    expect(snap.recentConnections[0]).toMatchObject({ count: 3, bytesTotal: 175 })
  })

  it('merges a row recorded before the exit country resolved into the inherited row', () => {
    const t = new NetworkTelemetry()
    t.record({ agent: 'antigravity', domain: 'aicode.googleapis.com', routeType: 'proxied', at: 1 })
    t.setEgress({
      ip: '91.245.92.38',
      countryName: '美国',
      countryCode: 'US',
      ipTypeLabel: '原生住宅',
      grade: 'A'
    })
    t.record({ agent: 'antigravity', domain: 'aicode.googleapis.com', routeType: 'proxied', at: 2 })
    t.record({ agent: 'antigravity', domain: 'aicode.googleapis.com', routeType: 'proxied', at: 3 })
    const snap = t.snapshot(4)
    expect(snap.recentConnections).toHaveLength(1)
    expect(snap.recentConnections[0]).toMatchObject({ countryCode: 'US', count: 3 })
  })
})

describe('exit stability, latency and activity', () => {
  it('keeps pulse heights and second boundaries stable when a larger request arrives', () => {
    const first = { at: 1999, bytes: 1800 }
    const samples = [first, { at: 2000, bytes: 10_000_000 }]
    expect(activityBucketsFromSamples(samples, 1999).at(-1)).toBeCloseTo(0.475)
    const next = activityBucketsFromSamples(samples, 2999)
    expect(next.at(-2)).toBeCloseTo(0.475)
    expect(next.at(-1)).toBe(1)
    expect(activityBucketsFromSamples(samples, 14000).some(Boolean)).toBe(false)
  })

  const profile = (countryCode: string, ip = '91.245.92.38') => ({
    ip,
    countryName: countryCode,
    countryCode,
    ipTypeLabel: '原生住宅' as const,
    grade: 'B' as const
  })

  it('keeps ipStableSince while the exit IP holds and marks a region jump', () => {
    const t = new NetworkTelemetry()
    t.setEgress(profile('US'), { now: 1_000, direct: false })
    expect(t.snapshot(1_500).egress).toMatchObject({
      status: 'normal',
      ipStableSince: 1_000,
      countryCode: 'US'
    })
    t.setEgress(profile('US'), { now: 4_000, direct: false })
    expect(t.snapshot(4_000).egress?.ipStableSince).toBe(1_000)
    t.setEgress(profile('DE', '203.0.113.8'), { now: 9_000, direct: false })
    expect(t.snapshot(9_500).egress).toMatchObject({
      status: 'region-changed',
      ipStableSince: 9_000,
      countryCode: 'DE'
    })
    t.setEgress(profile('DE', '203.0.113.8'), { now: 20_000, direct: false })
    expect(t.snapshot(20_000).egress).toMatchObject({
      status: 'region-changed',
      ipStableSince: 9_000
    })
  })

  it('marks a host-network exit as direct and stores the probe latency on Tavro', () => {
    const t = new NetworkTelemetry()
    t.setEgress(profile('CN', '1.2.3.4'), { now: 50, direct: true, probeLatencyMs: 20.4 })
    const snap = t.snapshot(80)
    expect(snap.egress?.status).toBe('direct')
    expect(snap.agents.find((agent) => agent.agent === 'tavro')).toMatchObject({
      routeMode: 'self-ip',
      latencyMs: 20
    })
  })

  it('records real latency, twelve activity buckets and naturally direct mirrors', () => {
    const t = new NetworkTelemetry()
    t.record({
      agent: 'antigravity',
      domain: 'googleapis.com',
      routeType: 'proxied',
      bytes: 2048,
      latencyMs: 550,
      sourceLabel: 'Antigravity',
      at: 10_000
    })
    t.record({
      agent: 'npm',
      domain: 'cdn.npmmirror.com',
      routeType: 'direct',
      bytes: 100,
      latencyMs: 30,
      sourceLabel: 'npm',
      at: 10_100
    })
    const snap = t.snapshot(12_000)
    const antigravity = snap.agents.find((agent) => agent.agent === 'antigravity')!
    expect(antigravity.latencyMs).toBe(550)
    expect(antigravity.routeMode).toBe('proxied')
    expect(antigravity.activityBuckets).toHaveLength(12)
    expect(antigravity.activityBuckets?.some((value) => value > 0)).toBe(true)
    const mirror = snap.recentConnections.find((row) => row.domain === 'cdn.npmmirror.com')
    expect(mirror).toMatchObject({
      isNaturallyDirect: true,
      sourceLabel: 'npm',
      latencyMs: 30,
      agent: 'other'
    })
    expect(mirror?.activityBuckets).toHaveLength(12)
    const idle = snap.agents.find((agent) => agent.agent === 'zcode')!
    expect(idle.routeMode).toBe('idle')
    expect(idle.latencyMs).toBeNull()
    expect(idle.bytesTotal).toBe(0)
  })
})

describe('isBareAddressDomain', () => {
  it('filters IPv4-mapped IPv6 and bare IPs with ports without rejecting hostnames', () => {
    expect(isBareAddressDomain('::ffff:1.1.1.1')).toBe(true)
    expect(isBareAddressDomain('1.1.1.1:443')).toBe(true)
    expect(isBareAddressDomain('[2001:db8::1]:443')).toBe(true)
    expect(isBareAddressDomain('2001:db8::1')).toBe(true)
    expect(isBareAddressDomain('example.com')).toBe(false)
    expect(isBareAddressDomain('api.anthropic.com:443')).toBe(false)
  })

  it('keeps loopback telemetry visible because local IPC/proxy traffic is not a bare-IP probe', () => {
    expect(isBareAddressDomain('127.0.0.1')).toBe(false)
    expect(isBareAddressDomain('127.0.0.1:443')).toBe(false)
    expect(isBareAddressDomain('[::1]:443')).toBe(false)
    expect(isBareAddressDomain('::ffff:127.0.0.1')).toBe(false)
  })
})

describe('end-to-end latency, download throughput, persistent stability, and root domain grouping', () => {
  it('measures latency only when first upstream response arrives, not on client-only proxy open', () => {
    const recorder = new ManagedConnectionTrafficRecorder()
    const observed: { firstObservation: boolean; latencyMs?: number }[] = []
    recorder.setObserver((traffic) => {
      observed.push({ firstObservation: traffic.firstObservation, latencyMs: traffic.latencyMs })
    })
    const client = new PassThrough()
    recorder.rememberChannel(client, CAPTURE_CHANNELS[0]!)
    const startedAt = 10_000
    const connection: ManagedConnection = {
      client,
      abort: new AbortController(),
      entry: {
        id: 'conn-1',
        host: 'api.anthropic.com',
        port: '443',
        protocol: 'CONNECT',
        source: 'claude',
        state: 'open',
        route: 'proxy',
        startedAt,
        bytesSent: 512,
        bytesReceived: 0
      }
    }
    // Client sends TLS ClientHello right after local proxy CONNECT 200 (0-1ms): no latency yet.
    recorder.report(connection, false)
    expect(observed).toEqual([{ firstObservation: true, latencyMs: undefined }])

    // Remote server returns TLS ServerHello / first byte 480ms later: emits real end-to-end latency.
    connection.firstResponseAt = startedAt + 480
    connection.entry.bytesReceived = 1024
    recorder.report(connection, false)
    expect(observed[1]).toEqual({ firstObservation: false, latencyMs: 480 })

    // Subsequent chunks do not re-emit latencyMs.
    connection.entry.bytesReceived = 4096
    recorder.report(connection, false)
    expect(observed[2]).toEqual({ firstObservation: false, latencyMs: undefined })
  })

  it('computes real-time downloadBytesPerSec over the recent sliding window', () => {
    const t = new NetworkTelemetry()
    t.record({
      agent: 'antigravity',
      domain: 'daily-cloudcode-pa.googleapis.com',
      routeType: 'proxied',
      bytes: 204_800,
      bytesReceived: 204_800,
      at: 10_000
    })
    // 204,800 bytes in 2s window => 102,400 B/s
    expect(t.snapshot(11_000).downloadBytesPerSec).toBe(102_400)
    // After the 2s window elapses, rate returns to 0
    expect(t.snapshot(13_500).downloadBytesPerSec).toBe(0)
  })

  it('persists ipStableSince across app restarts when exit IP stays unchanged', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'egress-stability-'))
    try {
      const storagePath = join(dir, 'network-egress-stability.json')
      const profile = buildNetworkEgress({
        ip: '80.174.61.71',
        countryCode: 'US',
        city: 'Los Angeles',
        region: 'California',
        org: 'AIRE NETWORKS',
        hosting: true
      })!
      const firstRun = new EgressStabilityTracker()
      await firstRun.attachStoragePath(storagePath)
      const first = firstRun.observe(profile, { now: 1_000_000, probeLatencyMs: 550 })
      expect(first?.ipStableSince).toBe(1_000_000)
      expect(first?.probeLatencyMs).toBe(550)

      await firstRun.settled()

      // Simulate restart 14 hours later with same IP
      const restarted = new EgressStabilityTracker()
      await restarted.attachStoragePath(storagePath)
      const afterRestart = restarted.observe(profile, { now: 1_000_000 + 14 * 3_600_000 })
      expect(afterRestart?.ipStableSince).toBe(1_000_000)
      expect(afterRestart?.status).toBe('normal')

      expect(
        restarted.observe({ ...profile, countryCode: 'ES', status: 'region-changed' })
      ).toMatchObject({ status: 'normal', ipStableSince: 1_000_000 })

      // Different IP in a different country resets ipStableSince and marks region-changed
      const moved = restarted.observe(
        { ...profile, ip: '203.0.113.10', countryCode: 'JP', countryName: '日本' },
        { now: 1_000_000 + 15 * 3_600_000 }
      )
      expect(moved?.ipStableSince).toBe(1_000_000 + 15 * 3_600_000)
      expect(moved?.status).toBe('region-changed')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('attaches stabilityStoragePath to an already-created singleton and preserves ipStableSince across restarts', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'egress-singleton-stability-'))
    try {
      const storagePath = join(dir, 'network-egress-stability.json')
      const profile = buildNetworkEgress({
        ip: '80.174.61.71',
        countryCode: 'US',
        city: 'Los Angeles',
        region: 'California',
        org: 'AIRE NETWORKS',
        hosting: true
      })!

      // Previous run persisted ipStableSince
      const prevRun = new EgressStabilityTracker()
      await prevRun.attachStoragePath(storagePath)
      expect(prevRun.observe(profile, { now: 1_000_000 })?.ipStableSince).toBe(1_000_000)

      await prevRun.settled()

      // Next run: traffic arrives before Network tab opens -> singleton created without storagePath
      resetNetworkMonitorTapForTests()
      const earlySingleton = getOrCreateNetworkMonitorService()
      // Later: Network tab opens -> attaches storagePath to the same singleton
      const attachedSingleton = getOrCreateNetworkMonitorService({
        stabilityStoragePath: storagePath
      })
      expect(attachedSingleton).toBe(earlySingleton)

      const tracker = (
        attachedSingleton as unknown as {
          telemetry: {
            setEgress: NetworkTelemetry['setEgress']
            snapshot: NetworkTelemetry['snapshot']
            stability: EgressStabilityTracker
          }
        }
      ).telemetry
      await tracker.stability.settled()
      tracker.setEgress(profile, { now: 1_000_000 + 8 * 3_600_000 })
      expect(tracker.snapshot(1_000_000 + 8 * 3_600_000).egress?.ipStableSince).toBe(1_000_000)

      // New IP is persisted via the late-attached storagePath
      tracker.setEgress(
        { ...profile, ip: '203.0.113.55', countryCode: 'US', countryName: '美国' },
        { now: 1_000_000 + 9 * 3_600_000 }
      )
      await tracker.stability.settled()
      const nextRestart = new EgressStabilityTracker()
      await nextRestart.attachStoragePath(storagePath)
      expect(
        nextRestart.observe(
          { ...profile, ip: '203.0.113.55', countryCode: 'US', countryName: '美国' },
          { now: 1_000_000 + 10 * 3_600_000 }
        )?.ipStableSince
      ).toBe(1_000_000 + 9 * 3_600_000)
    } finally {
      resetNetworkMonitorTapForTests()
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('groups subdomains by eTLD+1 root domain and preserves subdomain details', () => {
    expect(extractRootDomain('aicode.googleapis.com')).toBe('googleapis.com')
    expect(extractRootDomain('lh3.googleusercontent.com')).toBe('googleusercontent.com')
    expect(extractRootDomain('api.github.com')).toBe('github.com')
    expect(extractRootDomain('registry.npmjs.org')).toBe('npmjs.org')
    expect(extractRootDomain('registry.npmmirror.com')).toBe('npmmirror.com')
    expect(extractRootDomain('r.cnpmjs.org')).toBe('cnpmjs.org')
    expect(extractRootDomain('foo.bar.co.uk')).toBe('bar.co.uk')

    const grouped = groupConnectionsByRootDomain([
      {
        domain: 'aicode.googleapis.com',
        agent: 'antigravity',
        routeType: 'proxied',
        countryCode: 'US',
        count: 2,
        lastSeenAt: 100,
        bytesTotal: 1000,
        latencyMs: 410
      },
      {
        domain: 'play.googleapis.com',
        agent: 'antigravity',
        routeType: 'proxied',
        countryCode: 'US',
        count: 3,
        lastSeenAt: 200,
        bytesTotal: 2000,
        latencyMs: 430
      },
      {
        domain: 'daily-cloudcode-pa.googleapis.com',
        agent: 'antigravity',
        routeType: 'proxied',
        countryCode: 'US',
        count: 4,
        lastSeenAt: 300,
        bytesTotal: 3000,
        latencyMs: 440
      },
      {
        domain: 'www.googleapis.com',
        agent: 'antigravity',
        routeType: 'proxied',
        countryCode: 'US',
        count: 1,
        lastSeenAt: 400,
        bytesTotal: 4000,
        latencyMs: 450
      }
    ])
    expect(grouped).toHaveLength(1)
    expect(grouped[0]).toMatchObject({
      domain: 'googleapis.com',
      count: 10,
      bytesTotal: 10_000,
      latencyMs: 450,
      lastSeenAt: 400,
      subdomains: [
        'aicode.googleapis.com',
        'daily-cloudcode-pa.googleapis.com',
        'play.googleapis.com',
        'www.googleapis.com'
      ]
    })
  })
})
