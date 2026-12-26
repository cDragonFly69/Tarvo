import { mkdtempSync, rmSync } from 'node:fs'
import { createServer, request as httpRequest, type Server } from 'node:http'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { NetworkProxySettings } from '../../../shared/network/network-proxy'
import { forwardManagedHttp } from './network-forwarding'
import { ManagedHttpKeepAlivePool } from './network-http-keepalive-pool'
import { withAccountListener, type ListenerOptions } from './network-listeners'
import { NetworkService } from './network-service'

const tempDirs: string[] = []
const serversToClose: Server[] = []

afterEach(async () => {
  await Promise.all(
    serversToClose.splice(0).map(
      (server) =>
        new Promise<void>((resolve) => {
          server.close(() => resolve())
        })
    )
  )
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

async function listen(server: Server): Promise<number> {
  serversToClose.push(server)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return (server.address() as { port: number }).port
}

function sendViaProxy(
  proxyUrl: string,
  targetUrl: string,
  headers: Record<string, string> = { connection: 'keep-alive' }
): Promise<{ status: number; body: string }> {
  const parsed = new URL(proxyUrl)
  const auth =
    parsed.username || parsed.password
      ? `Basic ${Buffer.from(`${decodeURIComponent(parsed.username)}:${decodeURIComponent(parsed.password)}`).toString('base64')}`
      : undefined
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      {
        host: parsed.hostname,
        port: Number(parsed.port),
        method: 'GET',
        path: targetUrl,
        headers: auth ? { ...headers, 'proxy-authorization': auth } : headers
      },
      (res) => {
        let body = ''
        res.setEncoding('utf8')
        res.on('data', (chunk) => {
          body += chunk
        })
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body }))
      }
    )
    req.on('error', reject)
    req.end()
  })
}

function createFakeUpstreamProxy(label: string): {
  server: Server
  hits: () => number
  connects: () => number
} {
  let requestCount = 0
  let connectCount = 0
  const backend = createServer((_req, res) => {
    requestCount += 1
    res.writeHead(200, { 'content-type': 'text/plain', connection: 'keep-alive' })
    res.end(label)
  })
  const backendPortPromise = listen(backend)
  const server = createServer((_req, res) => {
    requestCount += 1
    res.writeHead(200, { 'content-type': 'text/plain', connection: 'keep-alive' })
    res.end(label)
  })
  server.on('connect', (_req, clientSocket, head) => {
    connectCount += 1
    void backendPortPromise.then((backendPort) => {
      const upstream = connect(backendPort, '127.0.0.1', () => {
        clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
        if (head.length > 0) {
          upstream.write(head)
        }
        upstream.pipe(clientSocket)
        clientSocket.pipe(upstream)
      })
      upstream.on('error', () => clientSocket.destroy())
      clientSocket.on('error', () => upstream.destroy())
    })
  })
  return { server, hits: () => requestCount, connects: () => connectCount }
}

describe('ManagedHttpKeepAlivePool hardening', () => {
  it('never pools when entry.route is null and resolveRoute is absent', async () => {
    const upstream = createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/plain', connection: 'keep-alive' })
      res.end('ok')
    })
    const upstreamPort = await listen(upstream)
    const pool = new ManagedHttpKeepAlivePool()
    let dials = 0

    const proxy = createServer((req, res) => {
      void forwardManagedHttp(
        {
          httpKeepAlivePool: pool,
          begin: (_channel, host, port, protocol, client) => ({
            entry: {
              id: `unresolved-${dials}`,
              source: 'executor',
              host,
              port: String(port),
              protocol,
              route: null,
              state: 'open',
              startedAt: Date.now(),
              bytesSent: 0,
              bytesReceived: 0
            },
            client,
            abort: new AbortController()
          }),
          connect: async (connection) => {
            dials += 1
            return await new Promise((resolveSocket, rejectSocket) => {
              const socket = connect(Number(connection.entry.port), connection.entry.host)
              socket.once('connect', () => resolveSocket(socket))
              socket.once('error', rejectSocket)
            })
          },
          finish: () => {}
        },
        { key: 'executor', source: 'executor' },
        req,
        res
      )
    })
    const proxyPort = await listen(proxy)

    const res1 = await sendViaProxy(
      `http://127.0.0.1:${proxyPort}`,
      `http://127.0.0.1:${upstreamPort}/a`
    )
    const res2 = await sendViaProxy(
      `http://127.0.0.1:${proxyPort}`,
      `http://127.0.0.1:${upstreamPort}/b`
    )
    expect(res1.body).toBe('ok')
    expect(res2.body).toBe('ok')
    expect(pool.size).toBe(0)
    expect(dials).toBe(2)
  })

  it('isolates ephemeral per-account listeners so different pinnedProxy routes never share sockets', async () => {
    const proxyA = createFakeUpstreamProxy('account-A')
    const proxyB = createFakeUpstreamProxy('account-B')
    const portA = await listen(proxyA.server)
    const portB = await listen(proxyB.server)

    const pool = new ManagedHttpKeepAlivePool()
    const listeners = new Map()
    const endpoints = new Map()
    let nextId = 0

    const baseOptions: ListenerOptions = {
      forwarding: {
        httpKeepAlivePool: pool,
        begin: (_channel, host, port, protocol, client) => ({
          entry: {
            id: `acct-${++nextId}`,
            source: 'executor',
            host,
            port: String(port),
            protocol,
            route: null,
            state: 'open',
            startedAt: Date.now(),
            bytesSent: 0,
            bytesReceived: 0
          },
          client,
          abort: new AbortController()
        }),
        connect: async () => {
          throw new Error('base connect must not be called')
        },
        finish: () => {}
      },
      trackSocket: () => {},
      isClosed: () => false,
      listeners,
      endpoints
    }

    const connectToPort = (port: number) => async () =>
      await new Promise<ReturnType<typeof connect>>((resolveSocket, rejectSocket) => {
        const socket = connect(port, '127.0.0.1')
        socket.once('connect', () => resolveSocket(socket))
        socket.once('error', rejectSocket)
      })

    const targetUrl = 'http://example.internal:80/v1/messages'
    const [resultA, resultB] = await Promise.all([
      withAccountListener(baseOptions, connectToPort(portA), (ep) => sendViaProxy(ep, targetUrl)),
      withAccountListener(baseOptions, connectToPort(portB), (ep) => sendViaProxy(ep, targetUrl))
    ])

    expect(resultA.body).toBe('account-A')
    expect(resultB.body).toBe('account-B')
    expect(proxyA.hits()).toBe(1)
    expect(proxyB.hits()).toBe(1)
    expect(pool.size).toBe(0)
  })

  it('populates entry.route & entry.proxyEndpoint on reused pooled connections and clears pool when capture proxy settings change', async () => {
    const proxyA = createFakeUpstreamProxy('proxy-A')
    const proxyB = createFakeUpstreamProxy('proxy-B')
    const portA = await listen(proxyA.server)
    const portB = await listen(proxyB.server)

    let currentProxySettings: NetworkProxySettings = {
      httpProxyUrl: `http://127.0.0.1:${portA}`,
      httpProxyBypassRules: ''
    }

    const dir = mkdtempSync(join(tmpdir(), 'tavro-ka-service-'))
    tempDirs.push(dir)
    const service = new NetworkService(join(dir, 'settings.json'), {
      proxySettings: () => currentProxySettings,
      systemProxy: async () => ({ kind: 'none' }),
      attributeOwners: false
    })

    try {
      await service.start()
      const proxyUrl = service.channelProxyUrl('executor')!
      const targetUrl = 'http://api.example.invalid:80/v1/ping'

      // First request dials proxy-A and populates monitor entry.
      const first = await sendViaProxy(proxyUrl, targetUrl)
      expect(first.body).toBe('proxy-A')

      // Second request reuses the Keep-Alive socket to proxy-A and MUST still populate route + proxyEndpoint.
      const second = await sendViaProxy(proxyUrl, targetUrl)
      expect(second.body).toBe('proxy-A')
      expect(proxyA.connects()).toBe(1)
      expect(proxyA.hits()).toBe(2)

      const entriesAfterReuse = service
        .snapshot()
        .entries.filter((e) => e.host === 'api.example.invalid')
      expect(entriesAfterReuse).toHaveLength(2)
      for (const entry of entriesAfterReuse) {
        expect(entry.route).toBe('proxy')
        expect(entry.proxyEndpoint).toBe(`http://127.0.0.1:${portA}`)
      }

      // Change capture proxy settings to proxy-B -> pool must clear immediately and route to proxy-B.
      currentProxySettings = {
        httpProxyUrl: `http://127.0.0.1:${portB}`,
        httpProxyBypassRules: ''
      }
      const third = await sendViaProxy(proxyUrl, targetUrl)
      expect(third.body).toBe('proxy-B')
      expect(proxyB.connects()).toBe(1)

      const latest = service
        .snapshot()
        .entries.find(
          (e) => e.host === 'api.example.invalid' && e.proxyEndpoint === `http://127.0.0.1:${portB}`
        )
      expect(latest?.route).toBe('proxy')
      expect(latest?.proxyEndpoint).toBe(`http://127.0.0.1:${portB}`)
    } finally {
      await service.close()
    }
  })

  it('evicts idle pool entries before older active in-flight entries when MAX_POOL_KEYS is reached', async () => {
    let releaseSlow!: () => void
    const slowGate = new Promise<void>((resolve) => {
      releaseSlow = resolve
    })
    let slowStarted!: () => void
    const slowEntered = new Promise<void>((resolve) => {
      slowStarted = resolve
    })

    const upstream = createServer((req, res) => {
      if (req.url === '/slow') {
        res.writeHead(200, { 'content-type': 'text/plain', connection: 'keep-alive' })
        res.flushHeaders()
        slowStarted()
        void slowGate.then(() => {
          res.end('slow-done')
        })
        return
      }
      res.writeHead(200, { 'content-type': 'text/plain', connection: 'keep-alive' })
      res.end(`fast:${req.url}`)
    })
    const upstreamPort = await listen(upstream)

    const pool = new ManagedHttpKeepAlivePool({ maxPoolKeys: 2 })
    const dial = () =>
      new Promise<ReturnType<typeof connect>>((resolveSocket, rejectSocket) => {
        const socket = connect(upstreamPort, '127.0.0.1')
        socket.once('connect', () => resolveSocket(socket))
        socket.once('error', rejectSocket)
      })

    const runPooled = (poolKey: string, path: string) =>
      new Promise<string>((resolve, reject) => {
        let ended = false
        const { outgoing, finish } = pool.openManagedRequest({
          poolKey,
          method: 'GET',
          host: '127.0.0.1',
          port: upstreamPort,
          path,
          headers: { host: `127.0.0.1:${upstreamPort}`, connection: 'keep-alive' },
          dial,
          onSocket: () => {},
          onFinish: () => {},
          isResponseEnded: () => ended
        })
        outgoing.once('response', (res) => {
          let body = ''
          res.setEncoding('utf8')
          res.on('data', (chunk) => {
            body += chunk
          })
          res.on('end', () => {
            ended = true
            finish()
            resolve(body)
          })
          res.on('error', (err) => {
            finish(err)
            reject(err)
          })
        })
        outgoing.on('error', (err) => {
          finish(err)
          reject(err)
        })
        outgoing.end()
      })

    try {
      // Key A (oldest) stays in-flight.
      const slowPromise = runPooled('key-A', '/slow')
      await slowEntered

      // Key B (newer) completes and becomes idle.
      expect(await runPooled('key-B', '/b')).toBe('fast:/b')
      expect(pool.size).toBe(2)

      // Key C triggers eviction at maxPoolKeys=2: must evict idle Key B, NOT in-flight Key A!
      expect(await runPooled('key-C', '/c')).toBe('fast:/c')
      expect(pool.size).toBe(2)

      // Now release Key A and verify it completed without being destroyed.
      releaseSlow()
      expect(await slowPromise).toBe('slow-done')
    } finally {
      pool.clear()
    }
  })
})
