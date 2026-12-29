import { afterEach, describe, expect, it, vi } from 'vitest'
import * as nodeProxyFetchModule from '../../../network/node-proxy-fetch'
import { buildNetworkEgress } from '../network-egress-grade'
import {
  defaultFetchExitSignals,
  mergeMultiSourceEgressSignals,
  parseExitPayload
} from '../network-egress-probe'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('multi-source concurrent egress intelligence', () => {
  it('parses ip.guide, ipwho.is, api.ipquery.io, api.ip.sb payloads and rejects malformed/error payloads', () => {
    const ipGuide = parseExitPayload({
      ip: '80.174.61.71',
      network: {
        cidr: '80.174.60.0/22',
        autonomous_system: {
          asn: 6282,
          name: 'Fiber Optical Network LLC',
          organization: 'Fiber Optical Network LLC',
          country: 'ES',
          rir: 'RIPE'
        }
      },
      location: {
        city: 'Los Angeles',
        country: 'United States',
        timezone: 'America/Los_Angeles'
      }
    })
    expect(ipGuide).toMatchObject({
      ip: '80.174.61.71',
      countryCode: 'US',
      city: 'Los Angeles',
      timezone: 'America/Los_Angeles',
      routeCidr: '80.174.60.0/22',
      asn: 'AS6282',
      asnOrg: 'Fiber Optical Network LLC',
      registeredCountryCode: 'ES',
      asnCountryCode: 'ES'
    })

    const ipWhoIs = parseExitPayload({
      ip: '80.174.61.71',
      success: true,
      country: 'United States',
      country_code: 'US',
      region: 'California',
      city: 'Los Angeles',
      connection: {
        asn: 6282,
        org: 'AS6282 Fiber Optical Network LLC',
        isp: 'Aire Networks del Mediterraneo S.L.',
        domain: 'https://AireNetworks.es/about'
      },
      timezone: { id: 'America/Los_Angeles' }
    })
    expect(ipWhoIs).toMatchObject({
      ip: '80.174.61.71',
      countryCode: 'US',
      region: 'California',
      city: 'Los Angeles',
      asn: 'AS6282',
      isp: 'Aire Networks del Mediterraneo S.L.',
      carrierName: 'Aire Networks del Mediterraneo S.L.',
      carrierDomain: 'airenetworks.es',
      timezone: 'America/Los_Angeles'
    })

    const ipQuery = parseExitPayload({
      ip: '80.174.61.71',
      isp: {
        asn: 'AS6282',
        org: 'Fiber Optical Network LLC',
        isp: 'Aire Networks del Mediterraneo S.L.'
      },
      location: {
        country: 'Spain',
        country_code: 'ES',
        city: 'Los Angeles',
        state: 'California',
        timezone: 'America/Los_Angeles'
      },
      risk: {
        is_datacenter: false,
        is_vpn: false,
        is_proxy: false,
        is_tor: true
      }
    })
    expect(ipQuery).toMatchObject({
      ip: '80.174.61.71',
      countryCode: 'ES',
      asn: 'AS6282',
      networkType: 'isp',
      hosting: false,
      proxy: false,
      abuseList: ['tor']
    })

    const ipSb = parseExitPayload({
      ip: '80.174.61.71',
      country_code: 'US',
      country: 'United States',
      region: 'California',
      city: 'Los Angeles',
      asn: 6282,
      asn_organization: 'Fiber Optical Network LLC',
      organization: 'Fiber Optical Network LLC',
      isp: 'Aire Networks del Mediterraneo S.L.',
      timezone: 'America/Los_Angeles'
    })
    expect(ipSb).toMatchObject({
      ip: '80.174.61.71',
      countryCode: 'US',
      asn: 'AS6282',
      asnOrg: 'Fiber Optical Network LLC',
      isp: 'Aire Networks del Mediterraneo S.L.',
      timezone: 'America/Los_Angeles'
    })

    expect(parseExitPayload({})).toBeNull()
    expect(parseExitPayload({ success: false, message: 'invalid ip' })).toBeNull()
    expect(parseExitPayload({ error: true, reason: 'rate limited' })).toBeNull()
    expect(parseExitPayload({ error: { code: 429, message: 'too many requests' } })).toBeNull()
  })

  it('concurrently merges 5 authoritative sources when api.ipapi.is fails with TLS ECONNRESET', async () => {
    const requestedUrls: string[] = []
    const fetchSpy = vi
      .spyOn(nodeProxyFetchModule, 'nodeProxyFetch')
      .mockImplementation(async (input) => {
        const url = String(input)
        requestedUrls.push(url)
        if (url.startsWith('https://api.ipapi.is/')) {
          throw new Error(
            'Client network socket disconnected before secure TLS connection was established (ECONNRESET)'
          )
        }
        if (url.startsWith('https://ip.guide/')) {
          return new Response(
            JSON.stringify({
              ip: '80.174.61.71',
              network: {
                cidr: '80.174.60.0/22',
                autonomous_system: {
                  asn: 6282,
                  name: 'Fiber Optical Network LLC',
                  organization: 'Fiber Optical Network LLC',
                  country: 'ES'
                }
              },
              location: {
                city: 'Los Angeles',
                country: 'United States',
                timezone: 'America/Los_Angeles'
              }
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          )
        }
        if (url.startsWith('https://ipinfo.io/json')) {
          return new Response(
            JSON.stringify({
              ip: '80.174.61.71',
              city: 'Los Angeles',
              region: 'California',
              country: 'US',
              org: 'AS6282 Fiber Optical Network LLC',
              timezone: 'America/Los_Angeles'
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          )
        }
        if (url.startsWith('https://ipwho.is/')) {
          return new Response(
            JSON.stringify({
              ip: '80.174.61.71',
              success: true,
              country: 'United States',
              country_code: 'US',
              region: 'California',
              city: 'Los Angeles',
              connection: {
                asn: 6282,
                org: 'Fiber Optical Network LLC',
                isp: 'Aire Networks del Mediterraneo S.L.',
                domain: 'airenetworks.es'
              },
              timezone: { id: 'America/Los_Angeles' }
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          )
        }
        if (url.startsWith('https://api.ipquery.io/')) {
          return new Response(
            JSON.stringify({
              ip: '80.174.61.71',
              isp: { asn: 'AS6282', org: 'Fiber Optical Network LLC', isp: 'Aire Networks' },
              location: {
                country: 'Spain',
                country_code: 'ES',
                city: 'Los Angeles',
                state: 'California'
              },
              risk: { is_datacenter: false, is_vpn: false, is_proxy: false, is_tor: false }
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          )
        }
        if (url.startsWith('http://ip-api.com/json/')) {
          return new Response(
            JSON.stringify({
              status: 'success',
              query: '80.174.61.71',
              country: 'Spain',
              countryCode: 'ES',
              isp: 'Aire Networks del Mediterraneo S.L.',
              org: 'Aire Networks',
              hosting: false,
              proxy: false,
              reverse: ''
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
        routeCidr: '80.174.60.0/22',
        asn: 'AS6282',
        asnOrg: 'Fiber Optical Network LLC',
        carrierDomain: 'airenetworks.es',
        carrierName: 'Aire Networks del Mediterraneo S.L.',
        networkType: 'isp',
        abuseList: [],
        timezone: 'America/Los_Angeles'
      })
      expect(requestedUrls.some((u) => u.includes('api.ip.sb') || u.includes('ipapi.co'))).toBe(
        false
      )
    } finally {
      fetchSpy.mockRestore()
    }
  })

  it('discards inconsistent IP entries during multi-source merge', () => {
    const merged = mergeMultiSourceEgressSignals([
      {
        source: 'ipinfo',
        signals: {
          ip: '80.174.61.71',
          countryCode: 'US',
          city: 'Los Angeles',
          timezone: 'America/Los_Angeles'
        }
      },
      {
        source: 'ipguide',
        signals: {
          ip: '80.174.61.71',
          countryCode: 'US',
          routeCidr: '80.174.60.0/22',
          asn: 'AS6282'
        }
      },
      {
        source: 'ipapi_com',
        signals: {
          ip: '198.51.100.99',
          countryCode: 'DE',
          city: 'Frankfurt',
          hosting: true,
          abuseList: ['tor']
        }
      }
    ])
    expect(merged).not.toBeNull()
    expect(merged).toMatchObject({
      ip: '80.174.61.71',
      countryCode: 'US',
      city: 'Los Angeles',
      routeCidr: '80.174.60.0/22',
      asn: 'AS6282',
      abuseList: []
    })
    expect(merged?.hosting).toBeUndefined()
  })

  it('merges remaining secondary sources when some secondary sources fail or time out', async () => {
    const fetchSpy = vi
      .spyOn(nodeProxyFetchModule, 'nodeProxyFetch')
      .mockImplementation(async (input) => {
        const url = String(input)
        if (url.startsWith('https://api.ipapi.is/') || url.startsWith('https://ip.guide/')) {
          throw new Error('ETIMEDOUT')
        }
        if (url.startsWith('https://api.ipquery.io/')) {
          return new Response(null, { status: 502 })
        }
        if (url.startsWith('https://ipinfo.io/json')) {
          return new Response(
            JSON.stringify({
              ip: '80.174.61.71',
              city: 'Los Angeles',
              region: 'California',
              country: 'US',
              org: 'AS6282 Fiber Optical Network LLC',
              timezone: 'America/Los_Angeles'
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          )
        }
        if (url.startsWith('https://ipwho.is/')) {
          return new Response(
            JSON.stringify({
              ip: '80.174.61.71',
              success: true,
              country: 'United States',
              country_code: 'US',
              connection: {
                asn: 6282,
                isp: 'Aire Networks del Mediterraneo S.L.',
                domain: 'airenetworks.es'
              }
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          )
        }
        if (url.startsWith('http://ip-api.com/json/')) {
          return new Response(
            JSON.stringify({
              status: 'success',
              query: '80.174.61.71',
              country: 'Spain',
              countryCode: 'ES',
              hosting: false,
              proxy: false
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          )
        }
        return new Response(null, { status: 404 })
      })

    try {
      const signals = await defaultFetchExitSignals([])
      expect(signals).toMatchObject({
        ip: '80.174.61.71',
        countryCode: 'US',
        city: 'Los Angeles',
        registeredCountryCode: 'ES',
        asn: 'AS6282',
        carrierDomain: 'airenetworks.es',
        networkType: 'isp'
      })
    } finally {
      fetchSpy.mockRestore()
    }
  })

  it('tolerates partial secondary source failures and falls back to api.ip.sb when all 5 secondary sources fail', async () => {
    const fetchSpy = vi
      .spyOn(nodeProxyFetchModule, 'nodeProxyFetch')
      .mockImplementation(async (input) => {
        const url = String(input)
        if (url.startsWith('https://api.ip.sb/geoip')) {
          return new Response(
            JSON.stringify({
              ip: '104.28.1.1',
              country_code: 'US',
              country: 'United States',
              city: 'San Jose',
              asn: 13335,
              asn_organization: 'Cloudflare, Inc.',
              timezone: 'America/Los_Angeles'
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          )
        }
        return new Response(null, { status: 503 })
      })

    try {
      const signals = await defaultFetchExitSignals([])
      expect(signals).toMatchObject({
        ip: '104.28.1.1',
        countryCode: 'US',
        city: 'San Jose',
        asn: 'AS13335'
      })
    } finally {
      fetchSpy.mockRestore()
    }
  })

  it('uses single-request fast path when api.ipapi.is succeeds without querying secondary sources', async () => {
    const requestedUrls: string[] = []
    const fetchSpy = vi
      .spyOn(nodeProxyFetchModule, 'nodeProxyFetch')
      .mockImplementation(async (input) => {
        const url = String(input)
        requestedUrls.push(url)
        if (url.startsWith('https://api.ipapi.is/')) {
          return new Response(
            JSON.stringify({
              ip: '80.174.61.71',
              reverse: 'exit.example.net',
              company: { name: 'Aire', domain: 'airenetworks.es', type: 'isp', country: 'ES' },
              asn: {
                asn: 6282,
                route: '80.174.60.0/22',
                org: 'Fiber Optical Network LLC',
                country: 'US'
              },
              location: {
                country: 'United States',
                country_code: 'US',
                city: 'Los Angeles',
                timezone: 'America/Los_Angeles'
              }
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          )
        }
        return new Response(null, { status: 500 })
      })

    try {
      const signals = await defaultFetchExitSignals([])
      expect(signals).toMatchObject({
        ip: '80.174.61.71',
        countryCode: 'US',
        registeredCountryCode: 'ES',
        routeCidr: '80.174.60.0/22'
      })
      expect(requestedUrls).toEqual(['https://api.ipapi.is/'])
    } finally {
      fetchSpy.mockRestore()
    }
  })
})
