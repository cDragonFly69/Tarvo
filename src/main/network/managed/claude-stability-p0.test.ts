import { EventEmitter } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_MANAGED_NETWORK_SETTINGS,
  managedNetworkSettingsSchema
} from '../../../shared/network/managed-network'
import {
  CLAUDE_EGRESS_ANOMALY_TTL_MS,
  CLAUDE_EGRESS_NORMAL_TTL_MS,
  ClaudeEgressGuard,
  isRestrictedClaudeRegion,
  type ClaudeEgressProbeResult
} from './claude-egress-guard'
import { probeClaudeEgressWithDeps, evaluateClaudeEgressPolicy } from './claude-egress-policy'
import { ClaudeProxyStallGuard } from './claude-proxy-stall-guard'
import { isClaudeTelemetryHost, shouldBlockManagedConnection } from './claude-telemetry-blocklist'
import { NetworkService } from './network-service'
import { createSystemPowerGuardController } from './network-service-lifecycle'

const cleanups: (() => Promise<void> | void)[] = []

afterEach(async () => {
  vi.restoreAllMocks()
  while (cleanups.length > 0) {
    await cleanups.pop()?.()
  }
})

describe('Claude stability P0: IP lock, country jump, DNS mismatch, and restricted region', () => {
  const strictPolicy = { claudeIpLockPolicy: 'strict-ip', claudeDnsConsistencyGuard: true } as const
  const proxyUrl = 'http://127.0.0.1:7890'
  const ip = '80.174.61.71'

  it('keeps a restricted DNS result when exit intelligence is unavailable', async () => {
    const guard = new ClaudeEgressGuard({
      probeEgress: () =>
        probeClaudeEgressWithDeps(proxyUrl, {
          fetchExitSignals: async () => null,
          fetchDohTrace: async () => ({ countryCode: 'mo' })
        })
    })
    expect(await guard.check({ proxyUrl, policy: strictPolicy })).toMatchObject({
      allowed: false,
      reason: 'dns-mismatch'
    })
  })

  it.each([
    ['US', 'ES'],
    ['ES', 'US']
  ])(
    'accepts %s with registered DNS country %s through the probe cache',
    async (country, registeredCountry) => {
      const guard = new ClaudeEgressGuard({
        probeEgress: () =>
          probeClaudeEgressWithDeps(proxyUrl, {
            fetchExitSignals: async () => ({
              ip,
              countryCode: country,
              registeredCountryCode: registeredCountry.toLowerCase()
            }),
            fetchDohTrace: async () => ({ countryCode: registeredCountry })
          })
      })
      const input = { proxyUrl, policy: strictPolicy }
      expect(await guard.check(input)).toMatchObject({
        allowed: true,
        probe: { registeredCountry }
      })
      expect(await guard.check(input)).toMatchObject({
        allowed: true,
        probe: { registeredCountry }
      })
    }
  )

  it.each([
    ['US', 'ES', 'CN'],
    ['US', 'ES', 'JP'],
    [null, 'HK', 'HK'],
    ['US', 'RU', 'RU']
  ])(
    'blocks unrelated or restricted DNS for %s / %s / %s even on the same IP',
    (country, registeredCountry, dnsCountry) => {
      expect(
        evaluateClaudeEgressPolicy({
          probe: { ip, country, registeredCountry, dnsCountry },
          baseline: { ip, country: 'ES', proxyUrl, recordedAt: 1 },
          policy: strictPolicy
        })
      ).toMatchObject({ allowed: false, reason: 'dns-mismatch' })
    }
  )

  it('ignores country relabeling only for the same known IP and preserves the trusted baseline', async () => {
    let probe: ClaudeEgressProbeResult = { ip, country: 'US', dnsCountry: 'US' }
    const guard = new ClaudeEgressGuard({ probeEgress: async () => probe })
    guard.trustCurrentEgress('claude', { ip, country: 'ES', proxyUrl })
    const check = () => guard.check({ proxyUrl, policy: strictPolicy, bypassCache: true })
    expect(await check()).toMatchObject({ allowed: true, baseline: { country: 'ES' } })
    probe = { ...probe, ip: null }
    expect(await check()).toMatchObject({ allowed: false, reason: 'country-jump' })
    probe = { ...probe, ip: '203.0.113.5' }
    expect(await check()).toMatchObject({ allowed: false, reason: 'country-jump' })
    guard.trustCurrentEgress('claude', { ip, country: 'ES', proxyUrl })
    probe = { ...probe, country: 'ES', dnsCountry: 'ES' }
    expect(await check()).toMatchObject({ allowed: false, reason: 'ip-change' })
  })

  it.each([
    [1, 2],
    [720, 720, 1]
  ])(
    'holds repeated changes until a verified uninterrupted half hour (%i min)',
    async (...intervals: number[]) => {
      let now = 0
      let probe: ClaudeEgressProbeResult | null = {
        ip: '192.0.2.1',
        country: 'US',
        dnsCountry: 'US'
      }
      const guard = new ClaudeEgressGuard({ now: () => now, probeEgress: async () => probe })
      const check = () =>
        guard.check({
          proxyUrl: 'http://localhost:8080',
          bypassCache: true,
          policy: { claudeIpLockPolicy: 'region-only', claudeDnsConsistencyGuard: true }
        })
      expect((await check()).allowed).toBe(true)
      probe = { ip: '192.0.2.1', country: 'ES', dnsCountry: 'ES' }
      expect((await check()).allowed).toBe(true)
      for (const [i, dt] of intervals.entries()) {
        now += dt * 60_000
        probe = { ip: `192.0.2.${i + 2}`, country: 'US', dnsCountry: 'US' }
        expect((await check()).allowed).toBe(i < intervals.length - 1)
      }
      now += 29 * 60_000
      expect(await check()).toMatchObject({
        allowed: false,
        reason: 'frequent-ip-change',
        detail: { stableElapsedMs: 1740000, requiredStableMs: 1800000 }
      })
      probe = { ip: '192.0.2.8', country: 'US', dnsCountry: 'US' }
      expect(await check()).toMatchObject({ allowed: false, detail: { stableElapsedMs: 0 } })
      now += 1800000
      probe = null
      expect((await check()).allowed).toBe(false)
      probe = { ip: '192.0.2.8', country: 'US', dnsCountry: 'CN' }
      expect(await check()).toMatchObject({ allowed: false, reason: 'dns-mismatch' })
      probe = { ip: '192.0.2.8', country: 'US', dnsCountry: 'US' }
      expect((await check()).allowed).toBe(false)
      now += 1799999
      expect((await check()).allowed).toBe(false)
      now++
      expect(await check()).toMatchObject({ allowed: true, baseline: { ip: '192.0.2.8' } })
    }
  )
  it('defaults claudeIpLockPolicy to strict-ip and claudeDnsConsistencyGuard to true on legacy migration', () => {
    expect(DEFAULT_MANAGED_NETWORK_SETTINGS.claudeIpLockPolicy).toBe('strict-ip')
    expect(DEFAULT_MANAGED_NETWORK_SETTINGS.claudeDnsConsistencyGuard).toBe(true)

    const migrated = managedNetworkSettingsSchema.parse({
      strictProxy: false,
      proxyUrl: '',
      blockedHosts: [],
      claudeProxy: { mode: 'auto', url: '' }
    })
    expect(migrated.claudeIpLockPolicy).toBe('strict-ip')
    expect(migrated.claudeDnsConsistencyGuard).toBe(true)
  })

  it('enforces strict-ip, region-only, off, dns-mismatch, restricted-region, in-flight dedupe, and trust recovery', async () => {
    let now = 1_700_000_000_000
    let probeCalls = 0
    let nextProbe: ClaudeEgressProbeResult = {
      ip: '198.51.100.10',
      country: 'US',
      dnsCountry: 'US'
    }
    let releaseDeferred: (() => void) | undefined

    const egressGuard = new ClaudeEgressGuard({
      now: () => now,
      probeEgress: async () => {
        probeCalls += 1
        if (releaseDeferred) {
          await new Promise<void>((resolve) => {
            const prev = releaseDeferred
            releaseDeferred = () => {
              prev?.()
              resolve()
            }
          })
        }
        return { ...nextProbe }
      }
    })

    // 1. Concurrent in-flight deduplication for same proxyUrl + scope
    releaseDeferred = () => {}
    const concurrent = [
      egressGuard.check({
        proxyUrl: 'http://127.0.0.1:7890',
        scope: 'claude',
        policy: { claudeIpLockPolicy: 'strict-ip', claudeDnsConsistencyGuard: true }
      }),
      egressGuard.check({
        proxyUrl: 'http://127.0.0.1:7890',
        scope: 'claude',
        policy: { claudeIpLockPolicy: 'strict-ip', claudeDnsConsistencyGuard: true }
      }),
      egressGuard.check({
        proxyUrl: 'http://127.0.0.1:7890',
        scope: 'claude',
        policy: { claudeIpLockPolicy: 'strict-ip', claudeDnsConsistencyGuard: true }
      })
    ]
    await Promise.resolve()
    releaseDeferred()
    releaseDeferred = undefined
    const results = await Promise.all(concurrent)
    expect(probeCalls).toBe(1)
    expect(results.every((r) => r.allowed)).toBe(true)
    expect(egressGuard.getBaseline('claude')).toMatchObject({
      ip: '198.51.100.10',
      country: 'US'
    })

    // 2. Normal TTL cache (3 min) prevents extra probes
    now += CLAUDE_EGRESS_NORMAL_TTL_MS - 1_000
    const cached = await egressGuard.check({
      proxyUrl: 'http://127.0.0.1:7890',
      scope: 'claude',
      policy: { claudeIpLockPolicy: 'strict-ip', claudeDnsConsistencyGuard: true }
    })
    expect(cached.allowed).toBe(true)
    expect(probeCalls).toBe(1)

    // 3. After TTL expires, same-country IP change blocks under strict-ip but passes under region-only
    now += 2_000
    nextProbe = { ip: '198.51.100.22', country: 'US', dnsCountry: 'US' }
    const strictIpChange = await egressGuard.check({
      proxyUrl: 'http://127.0.0.1:7890',
      scope: 'claude',
      policy: { claudeIpLockPolicy: 'strict-ip', claudeDnsConsistencyGuard: true }
    })
    expect(strictIpChange.allowed).toBe(false)
    if (!strictIpChange.allowed) {
      expect(strictIpChange.reason).toBe('ip-change')
      expect(strictIpChange.detail.previousIp).toBe('198.51.100.10')
      expect(strictIpChange.detail.currentIp).toBe('198.51.100.22')
    }

    const regionOnlySameCountry = await egressGuard.check({
      proxyUrl: 'http://127.0.0.1:7890',
      scope: 'claude',
      policy: { claudeIpLockPolicy: 'region-only', claudeDnsConsistencyGuard: true }
    })
    expect(regionOnlySameCountry.allowed).toBe(true)

    // 4. Cross-country jump blocks under both strict-ip and region-only
    now += CLAUDE_EGRESS_NORMAL_TTL_MS + 1_000
    nextProbe = { ip: '203.0.113.5', country: 'SG', dnsCountry: 'SG' }
    const countryJump = await egressGuard.check({
      proxyUrl: 'http://127.0.0.1:7890',
      scope: 'claude',
      policy: { claudeIpLockPolicy: 'region-only', claudeDnsConsistencyGuard: true }
    })
    expect(countryJump.allowed).toBe(false)
    if (!countryJump.allowed) {
      expect(countryJump.reason).toBe('country-jump')
      expect(countryJump.detail.previousCountry).toBe('US')
      expect(countryJump.detail.currentCountry).toBe('SG')
    }

    // 5. Trusting new egress updates baseline, invalidates cache, and restores pass-through
    const trusted = egressGuard.trustCurrentEgress('claude')
    expect(trusted).toMatchObject({ ip: '203.0.113.5', country: 'SG' })
    const afterTrust = await egressGuard.check({
      proxyUrl: 'http://127.0.0.1:7890',
      scope: 'claude',
      policy: { claudeIpLockPolicy: 'strict-ip', claudeDnsConsistencyGuard: true }
    })
    expect(afterTrust.allowed).toBe(true)

    // 6. DNS country mismatch blocks when claudeDnsConsistencyGuard is enabled
    now += CLAUDE_EGRESS_NORMAL_TTL_MS + 1_000
    nextProbe = { ip: '203.0.113.5', country: 'SG', dnsCountry: 'US' }
    const dnsMismatch = await egressGuard.check({
      proxyUrl: 'http://127.0.0.1:7890',
      scope: 'claude',
      policy: { claudeIpLockPolicy: 'off', claudeDnsConsistencyGuard: true }
    })
    expect(dnsMismatch.allowed).toBe(false)
    if (!dnsMismatch.allowed) {
      expect(dnsMismatch.reason).toBe('dns-mismatch')
    }

    // 7. Restricted regions (CN/HK/MO/RU/IR/KP) are blocked when claudeDnsConsistencyGuard is true
    for (const code of ['CN', 'HK', 'MO', 'RU', 'IR', 'KP']) {
      expect(isRestrictedClaudeRegion(code)).toBe(true)
    }
    now += CLAUDE_EGRESS_ANOMALY_TTL_MS + 1_000
    nextProbe = { ip: '1.2.3.4', country: 'HK', dnsCountry: 'HK' }
    const restricted = await egressGuard.check({
      proxyUrl: 'http://127.0.0.1:7890',
      scope: 'claude',
      policy: { claudeIpLockPolicy: 'off', claudeDnsConsistencyGuard: true }
    })
    expect(restricted.allowed).toBe(false)
    if (!restricted.allowed) {
      expect(restricted.reason).toBe('restricted-region')
    }

    // Disabling checks cannot bypass an existing stability gate.
    expect(
      (
        await egressGuard.check({
          proxyUrl: 'http://127.0.0.1:7890',
          policy: { claudeIpLockPolicy: 'off', claudeDnsConsistencyGuard: false }
        })
      ).allowed
    ).toBe(false)
    egressGuard.resetAll()
    const allOff = await egressGuard.check({
      proxyUrl: 'http://127.0.0.1:7890',
      scope: 'claude',
      policy: { claudeIpLockPolicy: 'off', claudeDnsConsistencyGuard: false }
    })
    expect(allOff.allowed).toBe(true)
  })

  it('trips ClaudeProxyStallGuard on country jump, logs plain reason, and recovers after trustCurrentEgress', async () => {
    let probe: ClaudeEgressProbeResult = { ip: '198.51.100.1', country: 'US', dnsCountry: 'US' }
    const onTrip = vi.fn()
    const egressGuard = new ClaudeEgressGuard({
      probeEgress: async () => ({ ...probe })
    })
    const guard = new ClaudeProxyStallGuard({
      resolveProxyEndpoint: async () => 'http://127.0.0.1:7890',
      isProtectionEnabled: () => true,
      probeProxy: async () => ({ responsive: true }),
      egressGuard,
      getEgressPolicy: () => ({ claudeIpLockPolicy: 'strict-ip', claudeDnsConsistencyGuard: true }),
      onTrip
    })
    cleanups.push(() => guard.dispose())

    await guard.assertEgressAllowed('http://127.0.0.1:7890', {
      host: 'api.anthropic.com',
      port: 443,
      kind: 'connect'
    })
    expect(guard.isBlocked()).toBe(false)

    egressGuard.invalidateCache()
    probe = { ip: '203.0.113.9', country: 'SG', dnsCountry: 'SG' }
    await expect(
      guard.assertEgressAllowed('http://127.0.0.1:7890', {
        host: 'api.anthropic.com',
        port: 443,
        kind: 'connect'
      })
    ).rejects.toThrow(/出口地区/)

    expect(onTrip).toHaveBeenCalledTimes(1)
    const snap = guard.snapshot()
    expect(snap.blocked).toBe(true)
    expect(snap.reason).toBe('country-jump')
    expect(snap.egressDetail).toMatchObject({ previousCountry: 'US', currentCountry: 'SG' })
    expect(snap.recentBlockedRequests[0]?.reasonMessage).toContain('美国')
    expect(snap.recentBlockedRequests[0]?.reasonMessage).toContain('新加坡')

    probe = { ip: '192.0.2.77', country: 'JP', dnsCountry: 'JP' }
    const afterTrust = await guard.trustCurrentEgress()
    expect(egressGuard.getBaseline()?.ip).toBe('192.0.2.77')
    expect(afterTrust.blocked).toBe(false)
    await expect(
      guard.assertEgressAllowed('http://127.0.0.1:7890', {
        host: 'api.anthropic.com',
        port: 443,
        kind: 'connect'
      })
    ).resolves.toBeUndefined()
  })
})

describe('Claude stability P0: sleep/resume anti-leak gate', () => {
  it('blocks on suspend, stays blocked on resume when proxy probe fails, and recovers only when probe passes', async () => {
    let proxyResponsive = false
    const onTrip = vi.fn()
    const guard = new ClaudeProxyStallGuard({
      resolveProxyEndpoint: async () => 'http://127.0.0.1:7890',
      isProtectionEnabled: () => true,
      probeProxy: async () => ({
        responsive: proxyResponsive,
        ...(proxyResponsive ? {} : { error: 'ECONNREFUSED' })
      }),
      onTrip
    })
    cleanups.push(() => guard.dispose())

    const powerMonitor = new EventEmitter()
    let resumePromise: Promise<void> | undefined
    const controller = createSystemPowerGuardController({
      powerMonitor,
      network: {
        handleSystemSuspend: () => {
          guard.handleSystemSuspend()
          return 1
        },
        handleSystemResume: async () => {
          resumePromise = guard.handleSystemResume().then(() => undefined)
          await resumePromise
        }
      }
    })
    cleanups.push(() => controller.dispose())

    // 1. Suspend immediately locks guard and blocks new Claude requests
    powerMonitor.emit('suspend')
    expect(guard.isSystemSuspending).toBe(true)
    expect(guard.isBlocked()).toBe(true)
    expect(guard.snapshot().reason).toBe('system-suspending')
    expect(() =>
      guard.assertAllowed({ host: 'api.anthropic.com', port: 443, kind: 'connect' })
    ).toThrow(/电脑休眠中/)

    // 2. Resume while proxy is still down -> transitions smoothly into proxy-unreachable, still blocked
    powerMonitor.emit('resume')
    await resumePromise
    expect(guard.isSystemSuspending).toBe(false)
    expect(guard.isBlocked()).toBe(true)
    expect(guard.snapshot().reason).toBe('proxy-unreachable')
    expect(() =>
      guard.assertAllowed({ host: 'api.anthropic.com', port: 443, kind: 'connect' })
    ).toThrow()

    // 3. Proxy comes back -> recovery probe passes -> guard clears block
    proxyResponsive = true
    const recovered = await guard.checkRecoveryNow(true)
    expect(recovered.blocked).toBe(false)
    expect(() =>
      guard.assertAllowed({ host: 'api.anthropic.com', port: 443, kind: 'connect' })
    ).not.toThrow()
  })
})

describe('Claude stability P0: Datadog telemetry domain blocking', () => {
  it('blocks http-intake.logs.us5.datadoghq.com only for Claude traffic when enabled', () => {
    expect(isClaudeTelemetryHost('datadoghq.com')).toBe(true)
    expect(isClaudeTelemetryHost('http-intake.logs.us5.datadoghq.com')).toBe(true)
    expect(isClaudeTelemetryHost('api.anthropic.com')).toBe(false)

    const claudeEntry = {
      id: 'dd-1',
      host: 'http-intake.logs.us5.datadoghq.com',
      port: '443',
      protocol: 'CONNECT',
      source: 'claude' as const,
      state: 'open' as const,
      route: null,
      startedAt: 1,
      bytesSent: 0,
      bytesReceived: 0
    }
    expect(shouldBlockManagedConnection(claudeEntry, () => true)).toBe(true)
    expect(claudeEntry.route).toBe('blocked')

    const claudeDisabledEntry = { ...claudeEntry, id: 'dd-2', route: null }
    expect(shouldBlockManagedConnection(claudeDisabledEntry, () => false)).toBe(false)

    const browserEntry = { ...claudeEntry, id: 'dd-3', source: 'browser' as const, route: null }
    expect(shouldBlockManagedConnection(browserEntry, () => true)).toBe(false)
  })
})

describe('Claude stability P0: dead proxy port + live system proxy one-click switch', () => {
  it('exposes suggestedSystemProxyUrl and recovers via switchClaudeProxyToSystem', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tavro-claude-p0-switch-'))
    cleanups.push(() => rm(dir, { recursive: true, force: true }))

    let currentProxy = 'http://127.0.0.1:7890'
    const service = new NetworkService(join(dir, 'managed-network-settings.json'), {
      claudeProxyStallGuard: {
        probeProxy: async (url) => ({
          responsive: url === 'http://127.0.0.1:1082',
          ...(url === 'http://127.0.0.1:1082' ? {} : { error: 'ECONNREFUSED' })
        }),
        detectSuggestedSystemProxy: async (failed) =>
          failed === 'http://127.0.0.1:7890' ? 'http://127.0.0.1:1082' : null
      }
    })
    cleanups.push(() => service.close())

    await service.saveSettings({
      revision: service.settingsSnapshot().revision,
      settings: {
        ...DEFAULT_MANAGED_NETWORK_SETTINGS,
        claudeProxy: { mode: 'proxy', url: currentProxy }
      }
    })

    // Trigger block on dead port 7890
    const guard = (service as unknown as { claudeStallGuard: ClaudeProxyStallGuard })
      .claudeStallGuard
    guard.trip('proxy-unreachable', currentProxy, {
      host: 'api.anthropic.com',
      port: 443,
      kind: 'connect'
    })

    // Wait for async suggested system proxy probe
    await vi.waitFor(() => {
      expect(service.claudeProxyGuardState().suggestedSystemProxyUrl).toBe('http://127.0.0.1:1082')
    })

    // Switch to system proxy and verify settings updated to auto
    const switched = await service.switchClaudeProxyToSystem('http://127.0.0.1:1082')
    expect(service.settingsSnapshot().settings.claudeProxy).toEqual({ mode: 'auto', url: '' })
    expect(switched.suggestedSystemProxyUrl).toBeNull()
  })

  it('normalizes localhost to 127.0.0.1 in switchClaudeProxyToSystem when strictProxy is enabled', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tavro-claude-p0-localhost-'))
    cleanups.push(() => rm(dir, { recursive: true, force: true }))

    const service = new NetworkService(join(dir, 'managed-network-settings.json'), {
      claudeProxyStallGuard: {
        probeProxy: async () => ({ responsive: true })
      }
    })
    cleanups.push(() => service.close())

    await service.saveSettings({
      revision: service.settingsSnapshot().revision,
      settings: {
        ...DEFAULT_MANAGED_NETWORK_SETTINGS,
        strictProxy: true,
        proxyUrl: 'http://127.0.0.1:7890',
        claudeProxy: { mode: 'proxy', url: 'http://127.0.0.1:7890' }
      }
    })

    await expect(service.switchClaudeProxyToSystem('http://localhost:1082')).resolves.toMatchObject(
      {
        blocked: false
      }
    )
    expect(service.settingsSnapshot().settings.proxyUrl).toBe('http://127.0.0.1:1082')
    expect(service.settingsSnapshot().settings.claudeProxy).toEqual({ mode: 'auto', url: '' })
  })
})

describe('Claude stability P0: review regressions', () => {
  it('populates dnsCountry in defaultProbeClaudeEgress and triggers dns-mismatch when it differs from exit country', async () => {
    const probe = await probeClaudeEgressWithDeps('http://127.0.0.1:7890', {
      fetchExitSignals: async () => ({ ip: '198.51.100.1', countryCode: 'JP' }),
      fetchDohTrace: async () => ({ countryCode: 'US' })
    })
    expect(probe).toEqual({ ip: '198.51.100.1', country: 'JP', dnsCountry: 'US' })

    const decision = evaluateClaudeEgressPolicy({
      probe: probe!,
      baseline: null,
      policy: { claudeIpLockPolicy: 'off', claudeDnsConsistencyGuard: true }
    })
    expect(decision.allowed).toBe(false)
    if (!decision.allowed) {
      expect(decision.reason).toBe('dns-mismatch')
      expect(decision.detail.dnsCountry).toBe('US')
      expect(decision.detail.currentCountry).toBe('JP')
    }
  })

  it('prevents stale handleSystemResume from unlocking after a second suspend and checks egressGuard on resume', async () => {
    let releaseProbe!: () => void
    let probeCallCount = 0
    let egressProbe: ClaudeEgressProbeResult = {
      ip: '198.51.100.1',
      country: 'US',
      dnsCountry: 'US'
    }
    const egressGuard = new ClaudeEgressGuard({
      probeEgress: async () => ({ ...egressProbe })
    })
    const guard = new ClaudeProxyStallGuard({
      resolveProxyEndpoint: async () => 'http://127.0.0.1:7890',
      isProtectionEnabled: () => true,
      probeProxy: async () => {
        probeCallCount += 1
        if (probeCallCount === 1) {
          await new Promise<void>((resolve) => {
            releaseProbe = resolve
          })
        }
        return { responsive: true }
      },
      egressGuard,
      getEgressPolicy: () => ({ claudeIpLockPolicy: 'strict-ip', claudeDnsConsistencyGuard: true }),
      onTrip: vi.fn()
    })
    cleanups.push(() => guard.dispose())

    // Establish US baseline
    await guard.assertEgressAllowed('http://127.0.0.1:7890')

    // First suspend -> resume (in-flight probe) -> second suspend before probe finishes
    guard.handleSystemSuspend()
    const staleResume = guard.handleSystemResume()
    await vi.waitFor(() => expect(probeCallCount).toBe(1))
    guard.handleSystemSuspend()
    releaseProbe()
    await staleResume

    expect(guard.isSystemSuspending).toBe(true)
    expect(guard.isBlocked()).toBe(true)
    expect(guard.snapshot().reason).toBe('system-suspending')

    // Second resume runs egressGuard.check() and catches country-jump instead of clearing block
    egressProbe = { ip: '203.0.113.5', country: 'SG', dnsCountry: 'SG' }
    const resumed = await guard.handleSystemResume()
    expect(guard.isSystemSuspending).toBe(false)
    expect(resumed.blocked).toBe(true)
    expect(resumed.reason).toBe('country-jump')
  })

  it('awaits in-flight livenessProbePromise and runs a fresh recovery check on checkRecoveryNow(true)', async () => {
    let releaseLiveness!: () => void
    let probeCallCount = 0
    const guard = new ClaudeProxyStallGuard({
      resolveProxyEndpoint: async () => 'http://127.0.0.1:7890',
      isProtectionEnabled: () => true,
      probeProxy: async () => {
        probeCallCount += 1
        if (probeCallCount === 1) {
          await new Promise<void>((resolve) => {
            releaseLiveness = resolve
          })
          return { responsive: false, error: 'ECONNREFUSED' }
        }
        return { responsive: true }
      },
      onTrip: vi.fn()
    })
    cleanups.push(() => guard.dispose())

    // Start an in-flight liveness check by transitioning active connections from 1 -> 0
    guard.setActiveClaudeConnections(1)
    guard.setActiveClaudeConnections(0)
    await vi.waitFor(() => expect(probeCallCount).toBe(1))

    // Call checkRecoveryNow(true) while liveness check is still in flight
    const recoveryPromise = guard.checkRecoveryNow(true)
    releaseLiveness()
    const state = await recoveryPromise

    expect(probeCallCount).toBe(2)
    expect(state.blocked).toBe(false)
  })
})
