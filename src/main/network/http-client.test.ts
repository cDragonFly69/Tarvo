import { createServer, request as httpRequest, type Server } from 'node:http'
import { afterEach, describe, expect, it } from 'vitest'
import { setNetworkProxySettingsSource } from '../browser/network/execution-routes/browser-network-proxy-settings-source'
import {
  fetchMainHttpClientProxied,
  getMainHttpClient,
  resolveNodeProxyEnvironment,
  setMainHttpClient
} from './http-client'

const PROXY_ENV_KEYS = [
  'HTTP_PROXY',
  'http_proxy',
  'HTTPS_PROXY',
  'https_proxy',
  'ALL_PROXY',
  'all_proxy',
  'NO_PROXY',
  'no_proxy'
]
const originalProxyEnv = Object.fromEntries(PROXY_ENV_KEYS.map((key) => [key, process.env[key]]))

function clearProxyEnv(): void {
  for (const key of PROXY_ENV_KEYS) {
    delete process.env[key]
  }
}

async function listen(server: Server): Promise<number> {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (!address || typeof address === 'string') {
    throw new Error('Server did not bind to a TCP port.')
  }
  return address.port
}

let servers: Server[] = []
afterEach(async () => {
  clearProxyEnv()
  setNetworkProxySettingsSource(null)
  setMainHttpClient(null)
  for (const [key, value] of Object.entries(originalProxyEnv)) {
    if (value === undefined) {
      delete process.env[key]
    } else {
      process.env[key] = value
    }
  }
  for (const server of servers) {
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
  servers = []
})

describe('node HTTP client proxy routing', () => {
  it('routes requests through HTTP_PROXY and ALL_PROXY', async () => {
    const origin = createServer((_request, response) => {
      response.writeHead(200, { 'content-type': 'text/plain' })
      response.end('origin-ok')
    })
    const originPort = await listen(origin)
    const proxied: string[] = []
    const proxy = createServer((request, response) => {
      proxied.push(request.url ?? '')
      const target = new URL(request.url ?? '')
      // agent: false keeps this forwarder off Node's global proxy agent.
      const upstream = httpRequest(
        target,
        { method: request.method, headers: request.headers, agent: false },
        (upstreamResponse) => {
          response.writeHead(upstreamResponse.statusCode ?? 502, upstreamResponse.headers)
          upstreamResponse.pipe(response)
        }
      )
      upstream.on('error', () => {
        response.writeHead(502)
        response.end()
      })
      request.pipe(upstream)
    })
    const proxyPort = await listen(proxy)
    servers = [origin, proxy]
    const originUrl = `http://127.0.0.1:${originPort}/archive.tar.gz`
    const proxyUrl = `http://127.0.0.1:${proxyPort}`
    clearProxyEnv()
    setMainHttpClient(null)

    process.env.HTTP_PROXY = proxyUrl
    const viaHttpProxy = await fetchMainHttpClientProxied(originUrl)
    expect(await viaHttpProxy.text()).toBe('origin-ok')
    expect(proxied).toHaveLength(1)

    clearProxyEnv()
    process.env.ALL_PROXY = proxyUrl
    const viaAllProxy = await fetchMainHttpClientProxied(originUrl)
    expect(await viaAllProxy.text()).toBe('origin-ok')
    expect(proxied).toHaveLength(2)

    expect(proxied).toEqual([originUrl, originUrl])

    if (!('bun' in process.versions)) {
      // Unrelated main-client requests keep using Node's direct fetch, not a mutated global dispatcher.
      const direct = await getMainHttpClient().fetch(originUrl)
      expect(await direct.text()).toBe('origin-ok')
      expect(proxied).toHaveLength(2)
    }
  })

  it('resolves configured Tavro proxy settings and proxy env precedence for Node requests', () => {
    setNetworkProxySettingsSource(() => ({
      httpProxyUrl: 'http://settings-proxy.local:8080',
      httpProxyBypassRules: 'internal.local;*.corp'
    }))
    expect(resolveNodeProxyEnvironment({})).toEqual({
      HTTP_PROXY: 'http://settings-proxy.local:8080',
      http_proxy: 'http://settings-proxy.local:8080',
      HTTPS_PROXY: 'http://settings-proxy.local:8080',
      https_proxy: 'http://settings-proxy.local:8080',
      NO_PROXY: 'internal.local,*.corp',
      no_proxy: 'internal.local,*.corp'
    })
    setNetworkProxySettingsSource(null)
    expect(
      resolveNodeProxyEnvironment({
        ALL_PROXY: 'http://all-proxy.local:8081',
        NO_PROXY: 'localhost'
      })
    ).toEqual({
      HTTP_PROXY: 'http://all-proxy.local:8081',
      http_proxy: 'http://all-proxy.local:8081',
      HTTPS_PROXY: 'http://all-proxy.local:8081',
      https_proxy: 'http://all-proxy.local:8081',
      NO_PROXY: 'localhost',
      no_proxy: 'localhost'
    })
    expect(
      resolveNodeProxyEnvironment({
        HTTP_PROXY: 'http://http-proxy.local:8082',
        HTTPS_PROXY: 'http://https-proxy.local:8083'
      })
    ).toMatchObject({
      HTTP_PROXY: 'http://http-proxy.local:8082',
      HTTPS_PROXY: 'http://https-proxy.local:8083'
    })
  })
})
