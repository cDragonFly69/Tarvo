import { createServer, request as httpRequest, type Server } from 'node:http'
import { afterEach, describe, expect, it } from 'vitest'
import { setNetworkProxySettingsSource } from '../browser/network/execution-routes/browser-network-proxy-settings-source'
import {
  fetchMainHttpClientProxied,
  fetchNodeHttpClientProxied,
  getMainHttpClient,
  resolveNodeProxyEnvironment,
  resolveNodeProxyEnvironmentForUrl,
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
    expect(
      resolveNodeProxyEnvironment({ ALL_PROXY: 'socks5://user:p%40ss@127.0.0.1:1080' })
    ).toEqual({
      HTTP_PROXY: 'socks5://user:p%40ss@127.0.0.1:1080',
      http_proxy: 'socks5://user:p%40ss@127.0.0.1:1080',
      HTTPS_PROXY: 'socks5://user:p%40ss@127.0.0.1:1080',
      https_proxy: 'socks5://user:p%40ss@127.0.0.1:1080'
    })
  })

  it('discovers the macOS system proxy when the GUI process has no proxy env', async () => {
    const proxied: string[] = []
    const proxy = createServer((request, response) => {
      proxied.push(request.url ?? '')
      response.writeHead(200, { 'content-type': 'text/plain' })
      response.end('system-proxy-ok')
    })
    const proxyPort = await listen(proxy)
    servers = [proxy]
    const proxyUrl = `http://127.0.0.1:${proxyPort}`
    const system = {
      kind: 'environment' as const,
      omittedBypassRules: 0,
      env: { HTTP_PROXY: proxyUrl, HTTPS_PROXY: proxyUrl, NO_PROXY: '' }
    }

    const response = await fetchNodeHttpClientProxied(
      'http://antigravity.example.test/manifests/darwin_arm64.json',
      undefined,
      {
        env: {},
        settings: null,
        platform: 'darwin',
        readSystemProxy: async () => system,
        readLoginShellEnv: async () => {
          throw new Error('Login shell must not be probed when the system proxy answers.')
        }
      }
    )

    expect(await response.text()).toBe('system-proxy-ok')
    expect(proxied).toEqual(['http://antigravity.example.test/manifests/darwin_arm64.json'])
  })

  it('discovers a pure SOCKS macOS system proxy for Node requests', async () => {
    const resolved = await resolveNodeProxyEnvironmentForUrl(
      'https://storage.googleapis.com/antigravity-cli/archive.tar.gz',
      {},
      {
        settings: null,
        platform: 'darwin',
        readSystemProxy: async () => ({
          kind: 'environment',
          omittedBypassRules: 0,
          env: {
            ALL_PROXY: 'socks5://127.0.0.1:1080',
            all_proxy: 'socks5://127.0.0.1:1080',
            NO_PROXY: '',
            no_proxy: ''
          }
        }),
        readLoginShellEnv: async () => {
          throw new Error('Login shell must not be probed when the system proxy answers.')
        }
      }
    )

    expect(resolved).toMatchObject({
      HTTP_PROXY: 'socks5://127.0.0.1:1080',
      HTTPS_PROXY: 'socks5://127.0.0.1:1080'
    })
    expect(resolved.NO_PROXY).toContain('127.0.0.1')
  })

  it('preserves socks5h and merges process NO_PROXY in login shell discovery', async () => {
    const resolved = await resolveNodeProxyEnvironmentForUrl(
      'https://storage.googleapis.com/antigravity-cli/archive.tar.gz',
      { NO_PROXY: 'process.internal' },
      {
        settings: null,
        platform: 'darwin',
        readSystemProxy: async () => ({ kind: 'none' }),
        readLoginShellEnv: async () => ({
          ALL_PROXY: 'socks5h://user:pass@127.0.0.1:1080',
          NO_PROXY: 'shell.internal'
        })
      }
    )

    expect(resolved.HTTP_PROXY).toBe('socks5h://user:pass@127.0.0.1:1080')
    expect(resolved.HTTPS_PROXY).toBe('socks5h://user:pass@127.0.0.1:1080')
    expect(resolved.NO_PROXY).toContain('process.internal')
    expect(resolved.NO_PROXY).toContain('shell.internal')
    expect(resolved.NO_PROXY).toContain('127.0.0.1')
  })

  it('falls back to the login shell proxy when macOS system proxy is absent', async () => {
    const proxied: string[] = []
    const proxy = createServer((request, response) => {
      proxied.push(request.url ?? '')
      response.writeHead(200)
      response.end('shell-proxy-ok')
    })
    const proxyPort = await listen(proxy)
    servers = [proxy]
    const proxyUrl = `http://127.0.0.1:${proxyPort}`
    const options = {
      env: {},
      settings: null,
      platform: 'darwin' as const,
      readSystemProxy: async () => ({ kind: 'none' as const }),
      readLoginShellEnv: async () => ({
        HTTP_PROXY: proxyUrl,
        HTTPS_PROXY: proxyUrl,
        NO_PROXY: 'corp.internal'
      })
    }

    const resolved = await resolveNodeProxyEnvironmentForUrl(
      'http://storage.googleapis.com/antigravity-cli/archive.tar.gz',
      options.env,
      options
    )
    expect(resolved).toMatchObject({
      HTTP_PROXY: proxyUrl,
      HTTPS_PROXY: proxyUrl
    })
    expect(resolved.NO_PROXY).toContain('corp.internal')
    expect(resolved.NO_PROXY).toContain('127.0.0.1')

    const response = await fetchNodeHttpClientProxied(
      'http://storage.googleapis.com/antigravity-cli/archive.tar.gz',
      undefined,
      options
    )
    expect(await response.text()).toBe('shell-proxy-ok')
    expect(proxied).toEqual(['http://storage.googleapis.com/antigravity-cli/archive.tar.gz'])
  })

  it('keeps loopback downloads direct even when a discovered proxy exists', async () => {
    const proxied: string[] = []
    const proxy = createServer((request, response) => {
      proxied.push(request.url ?? '')
      response.end('proxy-should-not-handle')
    })
    const origin = createServer((_request, response) => {
      response.writeHead(200)
      response.end('local-origin')
    })
    const proxyPort = await listen(proxy)
    const originPort = await listen(origin)
    servers = [proxy, origin]
    const proxyUrl = `http://127.0.0.1:${proxyPort}`

    const response = await fetchNodeHttpClientProxied(
      `http://127.0.0.1:${originPort}/archive.tar.gz`,
      undefined,
      {
        env: {},
        settings: null,
        platform: 'darwin',
        readSystemProxy: async () => ({
          kind: 'environment',
          omittedBypassRules: 0,
          env: { HTTP_PROXY: proxyUrl, HTTPS_PROXY: proxyUrl, NO_PROXY: '' }
        }),
        readLoginShellEnv: async () => {
          throw new Error('Login shell must not be probed for loopback targets.')
        }
      }
    )

    expect(await response.text()).toBe('local-origin')
    expect(proxied).toEqual([])
  })

  it('prefers explicit environment proxies over discovered system proxies', async () => {
    const proxied: string[] = []
    const proxy = createServer((request, response) => {
      proxied.push(request.url ?? '')
      response.writeHead(200)
      response.end('env-proxy-ok')
    })
    const proxyPort = await listen(proxy)
    servers = [proxy]
    const proxyUrl = `http://127.0.0.1:${proxyPort}`

    const response = await fetchNodeHttpClientProxied(
      'http://antigravity.example.test/manifest.json',
      undefined,
      {
        env: { HTTP_PROXY: proxyUrl, HTTPS_PROXY: proxyUrl },
        settings: null,
        platform: 'darwin',
        readSystemProxy: async () => {
          throw new Error('System proxy must not be read when proxy env is set.')
        }
      }
    )

    expect(await response.text()).toBe('env-proxy-ok')
    expect(proxied).toEqual(['http://antigravity.example.test/manifest.json'])
  })

  it('uses the main client fetchProxied path when one is provided', async () => {
    const calls: string[] = []
    setMainHttpClient({
      fetch: async () => {
        throw new Error('fetch must not be used when fetchProxied exists')
      },
      fetchProxied: async (url) => {
        calls.push(url)
        return new Response('proxied-client')
      },
      proxySession: () => null
    })

    const response = await fetchMainHttpClientProxied('http://example.test/update')

    expect(await response.text()).toBe('proxied-client')
    expect(calls).toEqual(['http://example.test/update'])
  })
})
