import { afterEach, describe, expect, it } from 'vitest'
import { createServer, type Server } from 'node:http'
import { once } from 'node:events'
import { detectLocalProxyCandidates } from '../../shield/shield-auto-detect'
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
})
