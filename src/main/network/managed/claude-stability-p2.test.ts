import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { nodeProxyFetch } from '../node-proxy-fetch'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_MANAGED_NETWORK_SETTINGS } from '../../../shared/network/managed-network'
import { checkClaudeController, restoreClaudeNode } from './claude-controller'
import { ClaudeDohResolver } from './claude-doh-resolver'
import { checkNetworkServiceClaudeHealth } from './claude-leak-health'
import { validateNetworkSettings } from './network-policy'

const openServers: Server[] = []

async function startMockServer(
  handler: (req: IncomingMessage, res: ServerResponse) => void
): Promise<{ url: string; port: number; server: Server }> {
  const server = createServer(handler)
  openServers.push(server)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (!address || typeof address === 'string') {
    throw new Error('Expected a TCP listener')
  }
  const { port } = address
  return { url: `http://127.0.0.1:${port}`, port, server }
}

afterEach(async () => {
  while (openServers.length > 0) {
    const server = openServers.pop()!
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
})

describe('claude-controller (anti-auto-switch & SSRF protection)', () => {
  it.each(['URLTest', 'Fallback', 'LoadBalance', 'url-test', 'fallback', 'load-balance'])(
    'flags %s auto-switch group as warn',
    async (groupType) => {
      const { url } = await startMockServer((req, res) => {
        if (req.url === '/proxies') {
          res.writeHead(200, { 'content-type': 'application/json' })
          res.end(
            JSON.stringify({
              proxies: {
                Claude: {
                  name: 'Claude',
                  type: groupType,
                  now: 'US-Residential-01',
                  all: ['US-Residential-01', 'US-Residential-02']
                },
                'US-Residential-01': { name: 'US-Residential-01', type: 'Shadowsocks' },
                'US-Residential-02': { name: 'US-Residential-02', type: 'Shadowsocks' }
              }
            })
          )
          return
        }
        res.writeHead(404).end()
      })

      const result = await checkClaudeController({
        ...DEFAULT_MANAGED_NETWORK_SETTINGS,
        claudeControllerUrl: url
      })

      expect(result.item.id).toBe('proxy-node')
      expect(result.item.status).toBe('warn')
      expect(result.item.summary).toContain('自动切节点')
      expect(result.item.summary).toContain('Claude')
      expect(result.currentNode).toBeUndefined()
    }
  )

  it('reports ok for Selector group pinned to a manual node and supports one-click restore via PUT /proxies/<group>', async () => {
    let selected = 'US-Residential-01'
    const putCalls: { url: string; auth?: string; body: unknown }[] = []

    const { url } = await startMockServer((req, res) => {
      if (req.method === 'GET' && req.url === '/proxies') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(
          JSON.stringify({
            proxies: {
              Claude: {
                name: 'Claude',
                type: 'Selector',
                now: selected,
                all: ['US-Residential-01', 'JP-Node-02']
              },
              'US-Residential-01': { name: 'US-Residential-01', type: 'Vmess' },
              'JP-Node-02': { name: 'JP-Node-02', type: 'Vmess' }
            }
          })
        )
        return
      }
      if (req.method === 'PUT' && req.url === '/proxies/Claude') {
        const chunks: Buffer[] = []
        req.on('data', (chunk: Buffer) => chunks.push(chunk))
        req.on('end', () => {
          const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')) as { name?: string }
          putCalls.push({
            url: req.url ?? '',
            auth: req.headers.authorization,
            body: parsed
          })
          if (parsed.name) {
            selected = parsed.name
          }
          res.writeHead(204).end()
        })
        return
      }
      res.writeHead(404).end()
    })

    const initial = await checkClaudeController(
      {
        ...DEFAULT_MANAGED_NETWORK_SETTINGS,
        claudeControllerUrl: url
      },
      'my-secret'
    )
    expect(initial.item.status).toBe('ok')
    expect(initial.item.summary).toContain('US-Residential-01')
    expect(initial.currentNode).toEqual({
      origin: url,
      group: 'Claude',
      node: 'US-Residential-01'
    })

    // Simulate external node drift away from the locked node.
    selected = 'JP-Node-02'
    const lockedSettings = {
      ...DEFAULT_MANAGED_NETWORK_SETTINGS,
      claudeControllerUrl: url,
      claudeNodeLock: initial.currentNode
    }
    const drifted = await checkClaudeController(lockedSettings, 'my-secret')
    expect(drifted.item.status).toBe('warn')
    expect(drifted.canRestoreNode).toBe(true)

    const restored = await restoreClaudeNode(lockedSettings, 'my-secret')
    expect(restored).toBe(true)
    expect(putCalls).toEqual([
      {
        url: '/proxies/Claude',
        auth: 'Bearer my-secret',
        body: { name: 'US-Residential-01' }
      }
    ])
    expect(selected).toBe('US-Residential-01')
  })

  it('supports Surge /v1/policy_groups with x-key auth', async () => {
    let seenKey: string | undefined
    const { url } = await startMockServer((req, res) => {
      if (req.url === '/v1/policy_groups') {
        seenKey = String(req.headers['x-key'] ?? '')
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(
          JSON.stringify({
            PROXY: [
              { name: 'US-Static-01', selected: true },
              { name: 'SG-02', selected: false }
            ]
          })
        )
        return
      }
      res.writeHead(404).end()
    })

    const result = await checkClaudeController(
      {
        ...DEFAULT_MANAGED_NETWORK_SETTINGS,
        claudeControllerUrl: url
      },
      'surge-key'
    )
    expect(seenKey).toBe('surge-key')
    expect(result.item.status).toBe('ok')
    expect(result.item.summary).toContain('US-Static-01')
  })

  it('rejects non-loopback controller URLs to prevent SSRF', async () => {
    const blockedUrls = [
      'http://example.com:9090',
      'http://192.168.1.50:9090',
      'http://169.254.169.254:80',
      'http://10.0.0.1:9090',
      'http://localhost@evil.com:9090',
      'http://127.0.0.1:9090/proxies',
      'https://127.0.0.1:9090'
    ]
    for (const badUrl of blockedUrls) {
      await expect(
        checkClaudeController({
          ...DEFAULT_MANAGED_NETWORK_SETTINGS,
          claudeControllerUrl: badUrl
        })
      ).rejects.toThrow()

      expect(() =>
        validateNetworkSettings({
          ...DEFAULT_MANAGED_NETWORK_SETTINGS,
          claudeControllerUrl: badUrl
        })
      ).toThrow(/本机地址/)
    }

    // Valid loopback addresses pass validation and normalize cleanly.
    expect(
      validateNetworkSettings({
        ...DEFAULT_MANAGED_NETWORK_SETTINGS,
        claudeControllerUrl: 'http://localhost:9090'
      }).claudeControllerUrl
    ).toBe('http://127.0.0.1:9090')
    expect(
      validateNetworkSettings({
        ...DEFAULT_MANAGED_NETWORK_SETTINGS,
        claudeControllerUrl: 'http://[::1]:9090'
      }).claudeControllerUrl
    ).toBe('http://[::1]:9090')
  })
})

describe('ClaudeDohResolver (encrypted IPv4-only DNS fallback)', () => {
  it('resolves IPv4 A records over proxy tunnel, ignores IPv6 AAAA and private IPs, falls back on failure, and caches within TTL', async () => {
    const requests: string[] = []
    let primaryFails = true

    const { url: mockDohBase, server } = await startMockServer((req, res) => {
      const parsed = new URL(req.url ?? '/', 'http://127.0.0.1')
      const provider = parsed.searchParams.get('provider') ?? ''
      const host = parsed.searchParams.get('name') ?? ''
      requests.push(`${provider}:${host}`)

      if (provider === 'cloudflare-dns.com' && primaryFails) {
        res.writeHead(503).end('unavailable')
        return
      }
      res.writeHead(200, { 'content-type': 'application/dns-json' })
      res.end(
        JSON.stringify({
          Status: 0,
          Answer: [
            { type: 28, TTL: 300, data: '2606:4700::6812:202f' },
            { type: 1, TTL: 300, data: '127.0.0.1' },
            { type: 1, TTL: 300, data: '10.0.0.8' },
            { type: 1, TTL: 300, data: '160.79.104.10' }
          ]
        })
      )
    })

    const tunnels: string[] = []
    server.on('connect', (req, socket) => {
      tunnels.push(req.url ?? '')
      socket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
      server.emit('connection', socket)
    })
    const resolver = new ClaudeDohResolver(async (targetUrl, init, env, options) => {
      const parsed = new URL(targetUrl)
      expect(parsed.searchParams.get('type')).toBe('A')
      const localUrl = new URL('http://resolver.invalid:443')
      localUrl.searchParams.set('provider', parsed.hostname)
      localUrl.searchParams.set('name', parsed.searchParams.get('name') ?? '')
      return nodeProxyFetch(localUrl.href, init, env, options)
    })

    // Primary fails (503) -> falls back to secondary (dns.google) -> returns public IPv4 only.
    const ip1 = await resolver.resolve('api.anthropic.com', mockDohBase)
    expect(tunnels).toEqual(['1.1.1.1:443', '8.8.8.8:443'])
    expect(ip1).toBe('160.79.104.10')
    expect(requests).toEqual([
      'cloudflare-dns.com:api.anthropic.com',
      'dns.google:api.anthropic.com'
    ])

    // Second call hits memory cache without issuing network queries.
    const ip2 = await resolver.resolve('api.anthropic.com', mockDohBase)
    expect(ip2).toBe('160.79.104.10')
    expect(requests).toHaveLength(2)

    // Clearing cache forces fresh query; primary succeeds now.
    primaryFails = false
    resolver.clear()
    const ip3 = await resolver.resolve('api.anthropic.com', mockDohBase)
    expect(ip3).toBe('160.79.104.10')
    expect(requests).toHaveLength(3)
    expect(requests[2]).toBe('cloudflare-dns.com:api.anthropic.com')
  })

  it('never returns IPv6 AAAA records even when no A record is present', async () => {
    const fetchSpy = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          Status: 0,
          Answer: [{ type: 28, TTL: 120, data: '2606:4700::1' }]
        }),
        { status: 200, headers: { 'content-type': 'application/dns-json' } }
      )
    })

    const resolver = new ClaudeDohResolver(fetchSpy)
    const ip = await resolver.resolve('api.anthropic.com', 'http://127.0.0.1:7890')
    expect(ip).toBeNull()
  })

  it('refuses to resolve without an upstream proxy', async () => {
    const resolver = new ClaudeDohResolver()
    await expect(resolver.resolve('api.anthropic.com', '   ')).rejects.toThrow(/代理/)
  })
})

describe('checkNetworkServiceClaudeHealth includes proxy-node check', () => {
  it('surfaces the 8th check item (proxy-node) in the health report', async () => {
    const { url } = await startMockServer((req, res) => {
      if (req.url === '/proxies') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(
          JSON.stringify({
            proxies: {
              Claude: {
                name: 'Claude',
                type: 'URLTest',
                now: 'US-Auto-1',
                all: ['US-Auto-1', 'US-Auto-2']
              },
              'US-Auto-1': { name: 'US-Auto-1', type: 'Trojan' }
            }
          })
        )
        return
      }
      res.writeHead(404).end()
    })

    const report = await checkNetworkServiceClaudeHealth({
      settings: {
        ...DEFAULT_MANAGED_NETWORK_SETTINGS,
        claudeProxy: { mode: 'direct', url: '' },
        claudeControllerUrl: url
      },
      protectionActive: false,
      refreshAuto: async () => ({ url: null, source: 'none' }),
      probes: {
        checkExternalClaude: async () => ({ id: 'external-claude', status: 'ok', summary: 'ok' }),
        checkShellConfig: async () => ({ id: 'shell-config', status: 'ok', summary: 'ok' }),
        checkClockSkew: async () => ({ id: 'clock-skew', status: 'ok', summary: 'ok' })
      }
    })

    expect(report.items).toHaveLength(8)
    const proxyNodeItem = report.items.find((item) => item.id === 'proxy-node')
    expect(proxyNodeItem).toBeDefined()
    expect(proxyNodeItem?.status).toBe('warn')
    expect(proxyNodeItem?.summary).toContain('自动切节点')
  })
})
