import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import {
  assertLoopbackControllerUrl,
  parseLocalControllerConfig,
  ProxyControllerClient
} from '../proxy-controller-client'

const servers: Server[] = []

afterEach(async () => {
  while (servers.length > 0) {
    const server = servers.pop()
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()))
    }
  }
})

type MockControllerState = {
  proxies: Record<string, { name: string; type: string; now?: string; all?: string[] }>
  expectedSecret?: string
  putRequests: { group: string; name: string }[]
}

async function startMockClashController(state: MockControllerState): Promise<string> {
  const server = createServer((req, res) => {
    if (state.expectedSecret) {
      const auth = req.headers.authorization
      if (auth !== `Bearer ${state.expectedSecret}`) {
        res.writeHead(401, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ message: 'Unauthorized' }))
        return
      }
    }
    const url = req.url ?? '/'
    if (req.method === 'GET' && url === '/proxies') {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ proxies: state.proxies }))
      return
    }
    if (req.method === 'PUT' && url.startsWith('/proxies/')) {
      const group = decodeURIComponent(url.slice('/proxies/'.length))
      const chunks: Buffer[] = []
      req.on('data', (chunk: Buffer) => chunks.push(chunk))
      req.on('end', () => {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as { name?: string }
        const entry = state.proxies[group]
        if (!entry || !body.name || !(entry.all ?? []).includes(body.name)) {
          res.writeHead(400, { 'content-type': 'application/json' })
          res.end(JSON.stringify({ message: 'Invalid proxy selection' }))
          return
        }
        entry.now = body.name
        state.putRequests.push({ group, name: body.name })
        res.writeHead(204)
        res.end()
      })
      return
    }
    res.writeHead(404)
    res.end()
  })
  servers.push(server)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = (server.address() as AddressInfo).port
  return `http://127.0.0.1:${port}`
}

describe('ProxyControllerClient', () => {
  it('rejects non-loopback controller URLs to prevent SSRF', async () => {
    expect(() => assertLoopbackControllerUrl('http://192.168.1.10:9090')).toThrow(/loopback/i)
    expect(() => assertLoopbackControllerUrl('http://example.com:9090')).toThrow(/loopback/i)
    expect(() => assertLoopbackControllerUrl('http://169.254.169.254:80')).toThrow(/loopback/i)
    expect(assertLoopbackControllerUrl('http://[::1]:9090').host).toBe('::1')
    for (const address of [
      'http://127.1:9090',
      'http://localhost@evil.com',
      'http://127.0.0.1:9090/path',
      'http://[::ffff:127.0.0.1]'
    ]) {
      expect(() => assertLoopbackControllerUrl(address)).toThrow()
    }
    expect(() => assertLoopbackControllerUrl('https://127.0.0.1:9090')).toThrow(/http/i)

    expect(assertLoopbackControllerUrl('http://localhost:9090')).toEqual({
      origin: 'http://127.0.0.1:9090',
      host: '127.0.0.1',
      port: 9090
    })

    const client = new ProxyControllerClient({
      endpoints: [{ url: 'http://10.0.0.1:9090' }]
    })
    await expect(client.getState()).rejects.toThrow(/loopback/i)
  })

  it('detects URLTest auto-switch groups, pins a fixed node, switches, and restores original', async () => {
    const mockState: MockControllerState = {
      proxies: {
        PROXY: {
          name: 'PROXY',
          type: 'Selector',
          now: '♻️ 自动选择',
          all: ['♻️ 自动选择', '日本 Tokyo 01', '美国 LA 02', '新加坡 SG 03', 'DIRECT']
        },
        '♻️ 自动选择': {
          name: '♻️ 自动选择',
          type: 'URLTest',
          now: '日本 Tokyo 01',
          all: ['日本 Tokyo 01', '美国 LA 02', '新加坡 SG 03']
        },
        '日本 Tokyo 01': { name: '日本 Tokyo 01', type: 'Shadowsocks' },
        '美国 LA 02': { name: '美国 LA 02', type: 'Shadowsocks' },
        '新加坡 SG 03': { name: '新加坡 SG 03', type: 'Shadowsocks' }
      },
      putRequests: []
    }
    const url = await startMockClashController(mockState)
    const client = new ProxyControllerClient({ endpoints: [{ url }] })

    const initial = await client.getState()
    expect(initial).toMatchObject({
      available: true,
      groupName: 'PROXY',
      groupKind: 'selector',
      isAutoSwitch: true,
      autoGroupName: '♻️ 自动选择',
      currentNode: '日本 Tokyo 01',
      selectedOption: '♻️ 自动选择',
      candidateNodes: ['日本 Tokyo 01', '美国 LA 02', '新加坡 SG 03'],
      isPinned: false
    })

    const pinned = await client.pinNode({})
    expect(mockState.putRequests).toEqual([{ group: 'PROXY', name: '日本 Tokyo 01' }])
    expect(pinned).toMatchObject({
      available: true,
      isAutoSwitch: false,
      currentNode: '日本 Tokyo 01',
      isPinned: true,
      previousSelection: '♻️ 自动选择'
    })

    const switched = await client.pinNode({ node: '美国 LA 02' })
    expect(switched).toMatchObject({
      available: true,
      isAutoSwitch: false,
      currentNode: '美国 LA 02',
      isPinned: true,
      previousSelection: '♻️ 自动选择'
    })

    const restored = await client.pinNode({ restore: true })
    expect(mockState.putRequests.at(-1)).toEqual({ group: 'PROXY', name: '♻️ 自动选择' })
    expect(restored).toMatchObject({
      available: true,
      isAutoSwitch: true,
      currentNode: '日本 Tokyo 01',
      isPinned: false
    })
  })

  it('recognizes Fallback groups and uses local YAML/JSON secret without leaking it in state', async () => {
    const secret = 'super-secret-controller-token-123'
    const mockState: MockControllerState = {
      expectedSecret: secret,
      proxies: {
        节点选择: {
          name: '节点选择',
          type: 'Fallback',
          now: '香港 HK 01',
          all: ['香港 HK 01', '台湾 TW 02']
        },
        '香港 HK 01': { name: '香港 HK 01', type: 'Trojan' },
        '台湾 TW 02': { name: '台湾 TW 02', type: 'Trojan' }
      },
      putRequests: []
    }
    const url = await startMockClashController(mockState)
    const port = new URL(url).port

    const yamlParsed = parseLocalControllerConfig(
      '/tmp/config.yaml',
      `external-controller: 127.0.0.1:${port}\nsecret: "${secret}"\n`
    )
    expect(yamlParsed).toEqual({ url: `http://127.0.0.1:${port}`, secret })

    const singboxParsed = parseLocalControllerConfig(
      '/tmp/config.json',
      JSON.stringify({
        experimental: { clash_api: { external_controller: `:9095`, secret: 'sb-key' } }
      })
    )
    expect(singboxParsed).toEqual({ url: 'http://127.0.0.1:9095', secret: 'sb-key' })

    const client = new ProxyControllerClient({
      homeDir: '/mock-home',
      env: {},
      ports: [],
      readTextFile: async (filePath) =>
        filePath.endsWith('com.follow.clash/config.yaml')
          ? `external-controller: 127.0.0.1:${port}\nsecret: "${secret}"\n`
          : null
    })
    const state = await client.getState()
    expect(state).toMatchObject({
      available: true,
      groupName: '节点选择',
      groupKind: 'fallback',
      isAutoSwitch: true,
      currentNode: '香港 HK 01',
      candidateNodes: ['香港 HK 01', '台湾 TW 02']
    })
    expect(JSON.stringify(state)).not.toContain(secret)
  })
})
