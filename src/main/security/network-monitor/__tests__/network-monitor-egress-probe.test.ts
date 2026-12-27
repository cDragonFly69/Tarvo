import { afterEach, describe, expect, it, vi } from 'vitest'
import { createServer, type Server } from 'node:http'
import { once } from 'node:events'
import { detectLocalProxyCandidates } from '../../shield/shield-auto-detect'
import * as nodeProxyFetchModule from '../../../network/node-proxy-fetch'
import { countryCodeFromCarrierDomain } from '../network-egress-country'
import { buildNetworkEgress } from '../network-egress-grade'
import {
  defaultFetchExitSignals,
  mergeSupplementalRegistrySignals,
  parseExitPayload
} from '../network-egress-probe'
import { NetworkMonitorService } from '../network-monitor-service'

const servers: Server[] = []

afterEach(async () => {
  while (servers.length > 0) {
    const server = servers.pop()
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()))
    }
  }
})

async function fakeProxyServer(payload: Record<string, unknown>): Promise<number> {
  const server = createServer((request, response) => {
    if (request.url && request.url.startsWith('http://')) {
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end(JSON.stringify(payload))
      return
    }
    response.writeHead(502)
    response.end()
  })
  servers.push(server)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') {
    throw new Error('No port')
  }
  return address.port
}

describe('network monitor egress probe through local proxy', () => {
  it('uses the detected local proxy instead of a bare direct fetch', async () => {
    const port = await fakeProxyServer({
      status: 'success',
      query: '91.245.92.38',
      countryCode: 'US',
      country: 'United States',
      isp: 'Comcast Cable Communications',
      org: 'Comcast Cable Communications',
      hosting: false,
      proxy: false
    })
    let requestedProxy: string | undefined
    const candidates = await detectLocalProxyCandidates({
      platform: 'darwin',
      env: {},
      readScutilProxy: async () => `HTTPEnable : 1\nHTTPProxy : 127.0.0.1\nHTTPPort : ${port}\n`,
      probePort: async (host, candidatePort) => host === '127.0.0.1' && candidatePort === port
    })
    expect(candidates[0]).toMatchObject({ host: '127.0.0.1', port })
    const service = new NetworkMonitorService({
      listProcessNames: async () => ['FlClash'],
      detectProxyCandidates: async () => candidates,
      fetchExitSignals: async (found) => {
        requestedProxy = `${found[0]?.host}:${found[0]?.port}`
        // drive the real default probe path against the fake proxy via nodeProxyFetch
        const { defaultFetchExitSignalsForTests } = await import('../network-monitor-service')
        return defaultFetchExitSignalsForTests(found)
      }
    })
    const snap = await service.refresh()
    expect(requestedProxy).toBe(`127.0.0.1:${port}`)
    expect(snap.egress).toMatchObject({
      ip: '91.245.92.38',
      countryCode: 'US',
      countryName: '美国',
      ipTypeLabel: '原生住宅',
      grade: 'A',
      status: 'normal'
    })
    expect(snap.egress?.ipStableSince).toEqual(expect.any(Number))
  })

  it('parses ip-api fields into full egress with datacenter classification', async () => {
    const port = await fakeProxyServer({
      status: 'success',
      query: '203.0.113.9',
      countryCode: 'JP',
      isp: 'Amazon AWS Data Center',
      org: 'Amazon AWS Data Center',
      hosting: true,
      proxy: true
    })
    const service = new NetworkMonitorService({
      listProcessNames: async () => [],
      detectProxyCandidates: async () => [
        { host: '127.0.0.1', port, protocol: 'http', source: 'scutil' }
      ]
    })
    const snap = await service.refresh()
    expect(snap.egress).toMatchObject({
      ip: '203.0.113.9',
      countryCode: 'JP',
      countryName: '日本',
      ipTypeLabel: '机房',
      grade: 'C',
      status: 'normal'
    })
    expect(snap.egress?.ipStableSince).toEqual(expect.any(Number))
  })

  it('degrades to null egress when no candidate is reachable', async () => {
    const service = new NetworkMonitorService({
      listProcessNames: async () => [],
      detectProxyCandidates: async () => [],
      fetchExitSignals: async () => null
    })
    const snap = await service.refresh()
    expect(snap.egress).toBeNull()
    expect(snap.proxyClientName).toBe('系统直连')
  })

  it('parses ipapi.is payload with all 8 detail fields and marks broadcast country mismatch as region-changed', () => {
    const signals = parseExitPayload({
      ip: '80.174.61.71',
      is_bogon: false,
      is_crawler: false,
      is_datacenter: false,
      is_tor: false,
      is_proxy: false,
      is_vpn: false,
      is_abuser: false,
      company: {
        name: 'AIRE NETWORKS DEL MEDITERRANEO SL UNIPERSONAL',
        domain: 'airenetworks.es',
        type: 'isp',
        country: 'ES'
      },
      asn: {
        asn: 6282,
        route: '80.174.60.0/22',
        descr: 'Fiber Optical Network LLC',
        org: 'Fiber Optical Network LLC',
        country: 'US',
        type: 'isp'
      },
      location: {
        country: 'United States',
        country_code: 'US',
        state: 'California',
        city: 'Los Angeles',
        timezone: 'America/Los_Angeles'
      }
    })
    expect(signals).not.toBeNull()
    const egress = buildNetworkEgress(signals!)
    expect(egress).toMatchObject({
      ip: '80.174.61.71',
      countryCode: 'US',
      countryName: '美国',
      city: 'Los Angeles',
      region: 'California',
      carrierName: 'AIRE NETWORKS DEL MEDITERRANEO SL UNIPERSONAL',
      org: 'AIRE NETWORKS DEL MEDITERRANEO SL UNIPERSONAL',
      carrierDomain: 'airenetworks.es',
      networkType: 'isp',
      asn: 'AS6282',
      asnOrg: 'Fiber Optical Network LLC',
      routeCidr: '80.174.60.0/22',
      hostname: null,
      timezone: 'America/Los_Angeles',
      abuseList: [],
      registeredCountryCode: 'ES',
      registeredCountryName: '西班牙',
      isBroadcastIp: true,
      status: 'region-changed'
    })
  })

  it('collects ipapi.is abuse flags and keeps normal status when countries align', () => {
    const signals = parseExitPayload({
      ip: '198.51.100.42',
      is_bogon: false,
      is_crawler: true,
      is_datacenter: true,
      is_tor: true,
      is_abuser: true,
      reverse: 'exit.example.net',
      company: {
        name: 'Example Cloud',
        domain: 'example.net',
        type: 'hosting',
        country: 'US'
      },
      asn: {
        asn: 64512,
        route: '198.51.100.0/24',
        org: 'Example ASN Org',
        country: 'US'
      },
      location: {
        country: 'United States',
        country_code: 'US',
        state: 'Virginia',
        city: 'Ashburn',
        timezone: 'America/New_York'
      }
    })
    const egress = buildNetworkEgress(signals!)
    expect(egress).toMatchObject({
      ip: '198.51.100.42',
      registeredCountryCode: 'US',
      registeredCountryName: '美国',
      isBroadcastIp: false,
      networkType: 'hosting',
      hostname: 'exit.example.net',
      abuseList: ['abuser', 'tor', 'crawler']
    })
    expect(egress?.status).toBeUndefined()
  })

  it('supplements flat api.ipapi.is payload with ip-api.com registry country to flag broadcast IPs', async () => {
    const fetchSpy = vi
      .spyOn(nodeProxyFetchModule, 'nodeProxyFetch')
      .mockImplementation(async (input) => {
        const url = String(input)
        if (url.startsWith('https://api.ipapi.is/')) {
          return new Response(
            JSON.stringify({
              ip: '80.174.61.71',
              hostname: null,
              is_bogon: false,
              company: 'AIRE NETWORKS DEL MEDITERRANEO SL UNIPERSONAL',
              asn: 'AS6282 Fiber Optical Network LLC',
              city: 'Los Angeles',
              region: 'California',
              country: 'United States',
              timezone: 'America/Los_Angeles'
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          )
        }
        if (url.startsWith('http://ip-api.com/json/80.174.61.71')) {
          return new Response(
            JSON.stringify({
              status: 'success',
              query: '80.174.61.71',
              country: 'Spain',
              countryCode: 'ES',
              isp: 'Aire Networks del Mediterraneo S.L.',
              org: 'Aire Networks',
              hosting: true,
              proxy: false
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          )
        }
        return new Response(null, { status: 404 })
      })
    try {
      const signals = await defaultFetchExitSignals([])
      expect(signals).not.toBeNull()
      const egress = buildNetworkEgress(signals!)
      expect(egress).toMatchObject({
        ip: '80.174.61.71',
        countryCode: 'US',
        countryName: '美国',
        city: 'Los Angeles',
        region: 'California',
        registeredCountryCode: 'ES',
        registeredCountryName: '西班牙',
        isBroadcastIp: true,
        status: 'region-changed',
        networkType: 'hosting'
      })
      expect(fetchSpy).toHaveBeenCalledTimes(2)
    } finally {
      fetchSpy.mockRestore()
    }
  })

  it('marks native IP as isBroadcastIp=false when supplemented registry matches actual country', () => {
    const primary = parseExitPayload({
      ip: '73.162.10.5',
      company: 'Comcast Cable Communications',
      asn: 'AS7922 Comcast Cable Communications',
      city: 'San Jose',
      region: 'California',
      country: 'United States',
      timezone: 'America/Los_Angeles'
    })
    const supplement = parseExitPayload({
      status: 'success',
      query: '73.162.10.5',
      country: 'United States',
      countryCode: 'US',
      isp: 'Comcast Cable Communications',
      org: 'Comcast Cable Communications',
      hosting: false,
      proxy: false
    })
    const merged = mergeSupplementalRegistrySignals(primary!, supplement)
    const egress = buildNetworkEgress(merged)
    expect(egress).toMatchObject({
      ip: '73.162.10.5',
      countryCode: 'US',
      countryName: '美国',
      registeredCountryCode: 'US',
      registeredCountryName: '美国',
      isBroadcastIp: false
    })
    expect(egress?.status).toBeUndefined()
  })

  it('uses carrierDomain ccTLD as secondary fallback for registered country while ignoring generic TLDs', () => {
    const esFallback = buildNetworkEgress({
      ip: '80.174.61.71',
      countryCode: 'US',
      city: 'Los Angeles',
      region: 'California',
      carrierDomain: 'airenetworks.es'
    })
    expect(esFallback).toMatchObject({
      countryCode: 'US',
      registeredCountryCode: 'ES',
      registeredCountryName: '西班牙',
      isBroadcastIp: true,
      status: 'region-changed'
    })

    const genericTld = buildNetworkEgress({
      ip: '198.51.100.10',
      countryCode: 'US',
      carrierDomain: 'example.io'
    })
    expect(genericTld?.registeredCountryCode).toBeUndefined()
    expect(genericTld?.isBroadcastIp).toBeUndefined()
    expect(genericTld?.status).toBeUndefined()
  })

  it('remains compatible with ip-api.com and ipinfo.io fallback payloads', () => {
    const ipApiSignals = parseExitPayload({
      status: 'success',
      query: '203.0.113.21',
      countryCode: 'JP',
      country: 'Japan',
      regionName: 'Tokyo',
      city: 'Tokyo',
      isp: 'NTT Communications',
      org: 'NTT Communications',
      as: 'AS2914 NTT America, Inc.',
      hosting: false,
      proxy: false,
      timezone: 'Asia/Tokyo',
      reverse: 'edge.ntt.example.jp'
    })
    expect(buildNetworkEgress(ipApiSignals!)).toMatchObject({
      ip: '203.0.113.21',
      countryCode: 'JP',
      carrierName: 'NTT Communications',
      networkType: 'isp',
      asn: 'AS2914',
      asnOrg: 'NTT America, Inc.',
      timezone: 'Asia/Tokyo',
      hostname: 'edge.ntt.example.jp',
      abuseList: []
    })

    const ipInfoSignals = parseExitPayload({
      ip: '8.8.8.8',
      hostname: 'dns.google',
      city: 'Mountain View',
      region: 'California',
      country: 'US',
      org: 'AS15169 Google LLC',
      timezone: 'America/Los_Angeles'
    })
    expect(buildNetworkEgress(ipInfoSignals!)).toMatchObject({
      ip: '8.8.8.8',
      countryCode: 'US',
      carrierName: 'Google LLC',
      asn: 'AS15169',
      asnOrg: 'Google LLC',
      hostname: 'dns.google',
      timezone: 'America/Los_Angeles',
      abuseList: []
    })

    const flatIpApiIsSignals = parseExitPayload({
      ip: '80.174.61.71',
      hostname: null,
      is_bogon: false,
      company: 'AIRE NETWORKS DEL MEDITERRANEO SL UNIPERSONAL',
      asn: 'AS6282 Fiber Optical Network LLC',
      city: 'Los Angeles',
      region: 'California',
      country: 'United States',
      timezone: 'America/Los_Angeles'
    })
    expect(buildNetworkEgress(flatIpApiIsSignals!)).toMatchObject({
      ip: '80.174.61.71',
      countryCode: 'US',
      countryName: '美国',
      city: 'Los Angeles',
      region: 'California',
      carrierName: 'AIRE NETWORKS DEL MEDITERRANEO SL UNIPERSONAL',
      asn: 'AS6282',
      asnOrg: 'Fiber Optical Network LLC',
      hostname: null,
      timezone: 'America/Los_Angeles',
      abuseList: []
    })
  })

  it('polls lightweight RTT latency only while active and updates snapshot without re-probing ipapi.is', async () => {
    vi.useFakeTimers()
    try {
      const fetchExitSignals = vi.fn(async () => ({
        ip: '80.174.61.71',
        countryCode: 'US',
        city: 'Los Angeles',
        region: 'California',
        latencyMs: 550
      }))
      const latencySamples = [412, 389, 445]
      let sampleIndex = 0
      const probeExitLatencyMs = vi.fn(async () => latencySamples[sampleIndex++] ?? 400)
      const service = new NetworkMonitorService({
        listProcessNames: async () => ['FlClash'],
        detectProxyCandidates: async () => [
          { host: '127.0.0.1', port: 7890, protocol: 'http', source: 'scutil' }
        ],
        fetchExitSignals,
        probeExitLatencyMs,
        latencyProbeIntervalMs: 5000
      })

      const pushed: number[] = []
      service.subscribe((snap) => {
        if (typeof snap.probeLatencyMs === 'number') {
          pushed.push(snap.probeLatencyMs)
        }
      })

      await service.refresh()
      expect(fetchExitSignals).toHaveBeenCalledTimes(1)
      expect(service.getSnapshot().probeLatencyMs).toBe(550)

      // Inactive: advancing time must not trigger background RTT probes.
      await vi.advanceTimersByTimeAsync(15000)
      expect(probeExitLatencyMs).not.toHaveBeenCalled()

      // Active: periodic RTT probes fire every 5s and push updated latency without re-calling fetchExitSignals.
      service.setActive(true)
      await vi.advanceTimersByTimeAsync(5000)
      expect(probeExitLatencyMs).toHaveBeenCalledTimes(1)
      expect(service.getSnapshot().probeLatencyMs).toBe(412)
      expect(service.getSnapshot().egress?.probeLatencyMs).toBe(412)

      await vi.advanceTimersByTimeAsync(5000)
      expect(probeExitLatencyMs).toHaveBeenCalledTimes(2)
      expect(service.getSnapshot().probeLatencyMs).toBe(389)
      expect(pushed).toEqual([412, 389])
      expect(fetchExitSignals).toHaveBeenCalledTimes(1)

      // Deactivating immediately pauses the timer (zero background waste).
      service.setActive(false)
      await vi.advanceTimersByTimeAsync(20000)
      expect(probeExitLatencyMs).toHaveBeenCalledTimes(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it('does not merge supplemental registry signals when IPs differ and ignores ZZ carrier TLD', () => {
    const primary = {
      ip: '203.0.113.10',
      countryCode: 'US',
      isp: 'Primary ISP'
    }
    const mismatched = mergeSupplementalRegistrySignals(primary, {
      ip: '198.51.100.20',
      countryCode: 'DE',
      hosting: true,
      proxy: true
    })
    expect(mismatched).toBe(primary)
    expect(mismatched.registeredCountryCode).toBeUndefined()

    const matched = mergeSupplementalRegistrySignals(primary, {
      ip: ' 203.0.113.10 ',
      countryCode: 'DE',
      hosting: false
    })
    expect(matched.registeredCountryCode).toBe('DE')
    expect(matched.networkType).toBe('isp')

    expect(countryCodeFromCarrierDomain('unknown.zz')).toBeUndefined()
  })
})
