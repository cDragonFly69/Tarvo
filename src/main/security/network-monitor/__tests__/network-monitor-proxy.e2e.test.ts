import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createServer as createHttpServer,
  request as httpRequest,
  type IncomingMessage,
  type Server,
  type ServerResponse
} from 'node:http'
import { connect as tcpConnect, createServer as createTcpServer } from 'node:net'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

vi.mock('electron', () => ({
  ipcMain: { handle: vi.fn(), on: vi.fn() },
  type: {}
}))

import { NetworkService } from '../../../network/managed/network-service'
import {
  getNetworkMonitorService,
  installManagedNetworkMonitorTap,
  recordNetworkMonitorTraffic,
  resetNetworkMonitorForTests
} from '../../../ipc/network-monitor'

type ServerHandle = { server: Server; close: () => Promise<void>; port: () => number }

async function listenHttp(
  handler: (req: IncomingMessage, res: ServerResponse) => void
): Promise<ServerHandle> {
  const server = createHttpServer(handler)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (!address || typeof address === 'string') {
    throw new Error('Server did not bind')
  }
  return {
    server,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
    port: () => address.port
  }
}

function basicProxyAuth(proxyUrl: string): string {
  const url = new URL(proxyUrl)
  const user = decodeURIComponent(url.username)
  const pass = decodeURIComponent(url.password)
  return `Basic ${Buffer.from(`${user}:${pass}`).toString('base64')}`
}

async function connectTunnel(proxyUrl: string, targetAuthority: string): Promise<number> {
  const proxy = new URL(proxyUrl)
  return new Promise<number>((resolve, reject) => {
    const socket = tcpConnect({ host: proxy.hostname, port: Number(proxy.port) }, () => {
      socket.write(
        [
          `CONNECT ${targetAuthority} HTTP/1.1`,
          `Host: ${targetAuthority}`,
          `Proxy-Authorization: ${basicProxyAuth(proxyUrl)}`,
          '',
          ''
        ].join('\r\n')
      )
    })
    let buffer = Buffer.alloc(0)
    let connected = false
    const finishUpstream = (): void => {
      socket.destroy()
      resolve(200)
    }
    socket.on('data', (chunk) => {
      if (!connected) {
        buffer = Buffer.concat([buffer, chunk])
        const headerEnd = buffer.indexOf('\r\n\r\n')
        if (headerEnd === -1) {
          return
        }
        connected = true
        const status = Number(buffer.subarray(0, headerEnd).toString('latin1').split(' ')[1])
        if (status !== 200) {
          socket.destroy()
          resolve(status)
          return
        }
        // Loopback may coalesce the CONNECT reply with the upstream bytes; the ping goes out either way.
        const rest = buffer.subarray(headerEnd + 4)
        if (rest.length > 0) {
          socket.write('ping-through-tunnel')
          finishUpstream()
          return
        }
        // Stay disconnected-bound until the ping is written, or a re-entrant upstream chunk resolves early.
        socket.write('ping-through-tunnel')
        return
      }
      finishUpstream()
    })
    socket.on('error', reject)
  })
}

async function listenTcp(): Promise<ServerHandle> {
  const server = createTcpServer((socket) => {
    socket.end('HTTP/1.1 200 OK\r\nContent-Length: 5\r\n\r\nhello')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (!address || typeof address === 'string') {
    throw new Error('Server did not bind')
  }
  return {
    server: server as unknown as Server,
    close: () =>
      new Promise<void>((resolve) => server.close(() => resolve()).once('error', () => resolve())),
    port: () => address.port
  }
}

const tempDirs: string[] = []

afterEach(async () => {
  resetNetworkMonitorForTests()
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) {
      await rm(dir, { recursive: true, force: true })
    }
  }
})

describe('network monitor real proxy telemetry', () => {
  it('records real bytes and connection counters from a CONNECT tunnel through the managed proxy', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'netmon-proxy-'))
    tempDirs.push(dir)
    const upstream = await listenTcp()
    const service = new NetworkService(join(dir, 'network.json'))
    installManagedNetworkMonitorTap(service)
    await service.start()
    const monitor = getNetworkMonitorService()
    try {
      const proxyUrl = service.channelProxyUrl('executor')!
      const status = await connectTunnel(proxyUrl, `127.0.0.1:${upstream.port()}`)
      expect(status).toBe(200)
      const snap = monitor.getSnapshot()
      const agent = snap.agents.find((entry) => entry.agent === 'other')
      expect(agent?.bytesTotal).toBeGreaterThan(0)
      const connection = snap.recentConnections.find((item) => item.domain === '127.0.0.1')
      expect(connection?.count).toBe(1)
    } finally {
      await service.close()
      await Promise.race([
        upstream.close(),
        new Promise<void>((resolve) => setTimeout(resolve, 1000).unref())
      ])
    }
  })

  it('counts a real HTTP forward request from the managed proxy', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'netmon-proxy-'))
    tempDirs.push(dir)
    const target = await listenHttp((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/plain' })
      res.end('pong-body')
    })
    const service = new NetworkService(join(dir, 'network.json'))
    installManagedNetworkMonitorTap(service)
    await service.start()
    const monitor = getNetworkMonitorService()
    try {
      const proxyUrl = service.channelProxyUrl('executor')!
      const endpoint = new URL(proxyUrl)
      const status = await new Promise<number>((resolve, reject) => {
        const req = httpRequest(
          {
            host: endpoint.hostname,
            port: Number(endpoint.port),
            method: 'GET',
            path: `http://127.0.0.1:${target.port()}/ping`,
            headers: { 'proxy-authorization': basicProxyAuth(proxyUrl) }
          },
          (res) => {
            res.resume()
            res.on('end', () => resolve(res.statusCode ?? 0))
          }
        )
        req.on('error', reject)
        req.end()
      })
      expect(status).toBe(200)
      const snap = monitor.getSnapshot()
      const agent = snap.agents.find((entry) => entry.agent === 'other')
      expect(agent?.bytesTotal).toBeGreaterThan(0)
      expect(snap.recentConnections.some((item) => item.domain === '127.0.0.1')).toBe(true)
    } finally {
      await service.close()
      await target.close()
    }
  })

  it('increments the connection count across two real connections to the same domain', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'netmon-proxy-'))
    tempDirs.push(dir)
    const target = await listenHttp((_req, res) => {
      res.writeHead(200)
      res.end('ok')
    })
    const service = new NetworkService(join(dir, 'network.json'))
    installManagedNetworkMonitorTap(service)
    await service.start()
    const monitor = getNetworkMonitorService()
    try {
      const proxyUrl = service.channelProxyUrl('executor')!
      const endpoint = new URL(proxyUrl)
      for (let i = 0; i < 2; i += 1) {
        await new Promise<void>((resolve, reject) => {
          const req = httpRequest(
            {
              host: endpoint.hostname,
              port: Number(endpoint.port),
              method: 'GET',
              path: `http://127.0.0.1:${target.port()}/ping`,
              headers: { 'proxy-authorization': basicProxyAuth(proxyUrl) }
            },
            (res) => {
              res.resume()
              res.on('end', () => resolve())
            }
          )
          req.on('error', reject)
          req.end()
        })
      }
      const snap = monitor.getSnapshot()
      const connection = snap.recentConnections.find((item) => item.domain === '127.0.0.1')
      expect(connection?.count).toBe(2)
    } finally {
      await service.close()
      await target.close()
    }
  })

  it('blocks a host configured in blockedHosts and counts it as blocked', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'netmon-proxy-'))
    tempDirs.push(dir)
    const target = await listenHttp((_req, res) => {
      res.writeHead(200)
      res.end('blocked')
    })
    const service = new NetworkService(join(dir, 'network.json'))
    await service.saveSettings({
      revision: 0,
      settings: {
        strictProxy: false,
        proxyUrl: '',
        blockedHosts: ['127.0.0.1'],
        claudeProxy: { mode: 'inherit', url: '' }
      }
    })
    installManagedNetworkMonitorTap(service)
    await service.start()
    const monitor = getNetworkMonitorService()
    try {
      const proxyUrl = service.channelProxyUrl('executor')!
      const endpoint = new URL(proxyUrl)
      const status = await new Promise<number>((resolve, reject) => {
        const req = httpRequest(
          {
            host: endpoint.hostname,
            port: Number(endpoint.port),
            method: 'GET',
            path: `http://127.0.0.1:${target.port()}/blocked`,
            headers: { 'proxy-authorization': basicProxyAuth(proxyUrl) }
          },
          (res) => {
            res.resume()
            res.on('end', () => resolve(res.statusCode ?? 0))
          }
        )
        req.on('error', reject)
        req.end()
      })
      expect(status).toBe(403)
      const snap = monitor.getSnapshot()
      expect(snap.totals.blocked).toBeGreaterThanOrEqual(1)
    } finally {
      await service.close()
      await target.close()
    }
  })

  it('does not leak the observed traffic from one agent into another', () => {
    const monitor = getNetworkMonitorService()
    recordNetworkMonitorTraffic({
      agent: 'claude',
      domain: 'api.anthropic.com',
      routeType: 'proxied',
      bytes: 128
    })
    recordNetworkMonitorTraffic({
      agent: 'codex',
      domain: 'api.openai.com',
      routeType: 'direct',
      bytes: 64
    })
    const snap = monitor.getSnapshot()
    const claude = snap.agents.find((entry) => entry.agent === 'claude')
    const codex = snap.agents.find((entry) => entry.agent === 'codex')
    expect(claude?.bytesTotal).toBe(128)
    expect(codex?.bytesTotal).toBe(64)
    expect(claude?.directCount).toBe(0)
  })
})
