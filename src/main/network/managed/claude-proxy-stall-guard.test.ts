import { mkdtemp, rm } from 'node:fs/promises'
import {
  connect as netConnect,
  createServer as createTcpServer,
  type AddressInfo,
  type Socket
} from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ClaudeEgressGuard } from './claude-egress-guard'
import { NetworkService } from './network-service'
import {
  ClaudeProxyStallGuard,
  MAX_RECENT_BLOCKED_REQUESTS,
  probeProxyProtocolResponsive,
  sanitizeProxyUrl
} from './claude-proxy-stall-guard'

type MockProxyMode = 'normal' | 'blackhole-connect' | 'blackhole-tunnel'

class ControllableMockProxy {
  mode: MockProxyMode = 'normal'
  connectRequests: string[] = []
  probeRequests = 0
  private tcpServer: ReturnType<typeof createTcpServer> | null = null
  private sockets = new Set<Socket>()
  private port = 0
  private targetPort: number

  constructor(targetPort: number) {
    this.targetPort = targetPort
  }

  get url(): string {
    return `http://127.0.0.1:${this.port}`
  }

  async start(preferredPort = 0): Promise<string> {
    if (this.tcpServer) {
      return this.url
    }
    this.tcpServer = createTcpServer((clientSocket) => {
      this.sockets.add(clientSocket)
      clientSocket.once('close', () => this.sockets.delete(clientSocket))
      if (this.mode === 'blackhole-connect') {
        clientSocket.resume()
        return
      }
      let buf = Buffer.alloc(0)
      const onHeader = (chunk: Buffer): void => {
        buf = Buffer.concat([buf, chunk])
        const headerEnd = buf.indexOf('\r\n\r\n')
        if (headerEnd === -1) {
          return
        }
        clientSocket.off('data', onHeader)
        const headerText = buf.subarray(0, headerEnd).toString('utf8')
        const extra = buf.subarray(headerEnd + 4)
        const firstLine = headerText.split('\r\n')[0] ?? ''
        const [method, target] = firstLine.split(' ')
        if (method === 'OPTIONS') {
          this.probeRequests++
          clientSocket.end('HTTP/1.1 200 OK\r\nContent-Length: 0\r\nConnection: close\r\n\r\n')
          return
        }
        if (method === 'CONNECT' && target) {
          this.connectRequests.push(target)
          if (this.mode === 'blackhole-connect') {
            return
          }
          if (this.mode === 'blackhole-tunnel') {
            clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
            clientSocket.resume()
            return
          }
          const upstream = netConnect(this.targetPort, '127.0.0.1')
          this.sockets.add(upstream)
          upstream.once('close', () => this.sockets.delete(upstream))
          upstream.once('connect', () => {
            clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
            if (extra.length > 0) {
              upstream.write(extra)
            }
            clientSocket.pipe(upstream)
            upstream.pipe(clientSocket)
          })
          upstream.on('error', () => clientSocket.destroy())
          clientSocket.on('error', () => upstream.destroy())
          return
        }
        clientSocket.end('HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\nok')
      }
      clientSocket.on('data', onHeader)
    })

    await new Promise<void>((resolve, reject) => {
      this.tcpServer!.once('error', reject)
      this.tcpServer!.listen(preferredPort, '127.0.0.1', () => {
        this.port = (this.tcpServer!.address() as AddressInfo).port
        resolve()
      })
    })
    return this.url
  }

  async stop(): Promise<void> {
    for (const socket of this.sockets) {
      socket.destroy()
    }
    this.sockets.clear()
    if (!this.tcpServer) {
      return
    }
    const closing = this.tcpServer
    this.tcpServer = null
    await new Promise<void>((resolve) => closing.close(() => resolve()))
  }
}

async function openConnectThroughLocalProxy(
  proxyEndpoint: string,
  targetAuthority: string
): Promise<{ statusCode: number; socket: Socket }> {
  const url = new URL(proxyEndpoint)
  const lines = [`CONNECT ${targetAuthority} HTTP/1.1`, `Host: ${targetAuthority}`]
  if (url.username || url.password) {
    const auth = Buffer.from(
      `${decodeURIComponent(url.username)}:${decodeURIComponent(url.password)}`
    ).toString('base64')
    lines.push(`Proxy-Authorization: Basic ${auth}`)
  }
  lines.push('', '')
  return new Promise((resolve, reject) => {
    const socket = netConnect(Number(url.port), url.hostname)
    let buf = Buffer.alloc(0)
    let settled = false
    const onData = (chunk: Buffer): void => {
      buf = Buffer.concat([buf, chunk])
      const headerEnd = buf.indexOf('\r\n\r\n')
      if (headerEnd === -1) {
        return
      }
      settled = true
      socket.off('data', onData)
      socket.off('error', onError)
      const statusLine = buf.subarray(0, headerEnd).toString('utf8').split('\r\n')[0] ?? ''
      const statusCode = Number(statusLine.split(' ')[1] ?? 0)
      const extra = buf.subarray(headerEnd + 4)
      if (extra.length > 0) {
        socket.unshift(extra)
      }
      resolve({ statusCode, socket })
    }
    const onError = (err: Error): void => {
      if (!settled) {
        settled = true
        reject(err)
      }
    }
    socket.on('data', onData)
    socket.once('error', onError)
    socket.once('connect', () => socket.write(lines.join('\r\n')))
  })
}

function withTimeout<T>(promise: Promise<T>, label: string, ms = 2_000): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error(`Timed out waiting for: ${label} (${ms}ms)`)), ms)
    )
  ])
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('ClaudeProxyStallGuard & fail-closed Claude proxy integration', () => {
  it('checks a local CONNECT-only proxy without sending credentials, then rejects a failed tunnel', async () => {
    const requests: string[] = []
    let accept = true
    const server = createTcpServer((socket) => {
      socket.once('data', (bytes) => {
        const request = bytes.toString('latin1')
        requests.push(request)
        if (request.startsWith('OPTIONS')) {
          socket.end()
        } else {
          socket.end(accept ? 'HTTP/1.1 200 OK\r\n\r\n' : 'HTTP/1.1 502 Bad Gateway\r\n\r\n')
        }
      })
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    try {
      const address = server.address()
      if (!address || typeof address === 'string') {
        throw new Error('Expected TCP proxy address')
      }
      const endpoint = `http://user:example@127.0.0.1:${address.port}`
      expect((await probeProxyProtocolResponsive(endpoint)).responsive).toBe(true)
      expect(requests.map((line) => line.split('\r\n')[0])).toEqual([
        'OPTIONS * HTTP/1.1',
        'CONNECT 127.0.0.1:0 HTTP/1.1'
      ])
      expect(requests.join('')).not.toMatch(/authorization|example/i)
      accept = false
      expect((await probeProxyProtocolResponsive(endpoint)).responsive).toBe(false)
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()))
    }
  })

  it('verifies local proxy protocol liveness distinguishes responsive, blackholed, and stopped proxies', async () => {
    const echoServer = createTcpServer((s) => s.pipe(s))
    await new Promise<void>((r) => echoServer.listen(0, '127.0.0.1', r))
    const echoPort = (echoServer.address() as AddressInfo).port
    const mockProxy = new ControllableMockProxy(echoPort)
    try {
      const url = await mockProxy.start()
      const ok = await probeProxyProtocolResponsive(url, 300)
      expect(ok.responsive).toBe(true)

      mockProxy.mode = 'blackhole-connect'
      const hung = await probeProxyProtocolResponsive(url, 120)
      expect(hung.responsive).toBe(false)
      expect(hung.error).toBe('ETIMEDOUT')

      await mockProxy.stop()
      const refused = await probeProxyProtocolResponsive(url, 300)
      expect(refused.responsive).toBe(false)
    } finally {
      await mockProxy.stop()
      await new Promise<void>((r) => echoServer.close(() => r()))
    }
  })

  it('runs full lifecycle: normal pass-through -> tunnel blackhole stall block -> port closed block -> zero DNS leak -> auto-recovery', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tavro-claude-stall-'))
    const settingsPath = join(dir, 'managed-network-settings.json')
    const echoSockets = new Set<Socket>()
    const echoServer = createTcpServer((socket) => {
      echoSockets.add(socket)
      socket.once('close', () => echoSockets.delete(socket))
      socket.on('data', (chunk) => {
        socket.write(Buffer.concat([Buffer.from('echo:'), chunk]))
      })
    })
    await new Promise<void>((r) => echoServer.listen(0, '127.0.0.1', r))
    const echoPort = (echoServer.address() as AddressInfo).port

    const mockProxy = new ControllableMockProxy(echoPort)
    const proxyUrl = await mockProxy.start()
    const proxyPort = Number(new URL(proxyUrl).port)

    const network = new NetworkService(settingsPath, {
      claudeProxyStallGuard: {
        connectHandshakeTimeoutMs: 250,
        firstByteStallTimeoutMs: 200,
        activeProbeIntervalMs: 120,
        recoveryProbeIntervalMs: 80,
        probeTimeoutMs: 120,
        stallCooldownMs: 300
      }
    })

    try {
      await network.start()
      await network.saveSettings({
        revision: 0,
        settings: {
          strictProxy: false,
          proxyUrl: '',
          blockedHosts: [],
          claudeProxy: { mode: 'proxy', url: proxyUrl },
          claudeProcessGuard: true,
          claudeTelemetryBlock: true
        }
      })

      const claudeEndpoint = network.channelProxyUrl('claude')
      expect(claudeEndpoint).toBeTruthy()

      // 1. The upstream receives the hostname, not a locally resolved address.
      const conn1 = await withTimeout(
        openConnectThroughLocalProxy(claudeEndpoint!, 'api.anthropic.com:443'),
        'conn1 connect'
      )
      expect(conn1.statusCode).toBe(200)
      const reply1 = await withTimeout(
        new Promise<string>((resolve, reject) => {
          conn1.socket.once('data', (buf) => resolve(buf.toString('utf8')))
          conn1.socket.once('error', reject)
          conn1.socket.write('hello-claude')
        }),
        'reply1'
      )
      expect(reply1).toBe('echo:hello-claude')
      expect(mockProxy.connectRequests).toContain('api.anthropic.com:443')
      expect(network.claudeProxyGuardState().blocked).toBe(false)

      // Three liveness probes span the first-byte deadline of the already-live tunnel.
      const before = mockProxy.probeRequests
      await vi.waitFor(() => expect(mockProxy.probeRequests - before).toBeGreaterThanOrEqual(3))
      expect(conn1.socket.destroyed).toBe(false)
      expect(network.claudeProxyGuardState().blocked).toBe(false)

      // 2. Simulate upstream proxy blackhole (port open, accepts CONNECT, returns 0 bytes).
      mockProxy.mode = 'blackhole-tunnel'
      conn1.socket.resume()
      const conn1Closed = new Promise<void>((resolve) =>
        conn1.socket.once('close', () => resolve())
      )
      const conn2 = await withTimeout(
        openConnectThroughLocalProxy(claudeEndpoint!, 'api.anthropic.com:443'),
        'conn2 connect'
      )
      expect(conn2.statusCode).toBe(200)
      conn2.socket.resume()
      const conn2Closed = new Promise<void>((resolve) =>
        conn2.socket.once('close', () => resolve())
      )
      conn2.socket.write('client-hello-into-blackhole')

      await vi.waitFor(() => expect(network.claudeProxyGuardState().blocked).toBe(true))
      expect(network.claudeProxyGuardState().reason).toBe('proxy-stalled')
      // Both the stalled tunnel AND existing active Claude tunnel must be cut immediately.
      await withTimeout(Promise.all([conn1Closed, conn2Closed]), 'conn1+conn2 closed')

      // 3. While blocked, new Claude requests are rejected immediately locally (503) without dialing proxy!
      const requestsBeforeBlock = mockProxy.connectRequests.length
      const blockedAttempt = await withTimeout(
        openConnectThroughLocalProxy(claudeEndpoint!, 'api.anthropic.com:443'),
        'blockedAttempt'
      )
      expect(blockedAttempt.statusCode).toBe(503)
      blockedAttempt.socket.destroy()
      for (const channel of ['executor', 'app', 'browser'] as const) {
        const denied = await openConnectThroughLocalProxy(
          network.channelProxyUrl(channel)!,
          'api.anthropic.com:443'
        )
        denied.socket.destroy()
        expect(denied.statusCode).toBe(503)
      }
      expect(mockProxy.connectRequests.length).toBe(requestsBeforeBlock)

      // 4. Stop proxy completely (port closed) -> stays blocked and never recovers while down.
      await withTimeout(mockProxy.stop(), 'mockProxy.stop')
      await network.recheckClaudeProxyGuard()
      expect(network.claudeProxyGuardState().blocked).toBe(true)

      const blockedWhileDown = await withTimeout(
        openConnectThroughLocalProxy(claudeEndpoint!, 'api.anthropic.com:443'),
        'blockedWhileDown'
      )
      expect(blockedWhileDown.statusCode).toBe(503)
      blockedWhileDown.socket.destroy()

      // 5. Anti-DNS-leak & zero-direct-fallback assertion:
      // Every entry recorded for api.anthropic.com must be either 'proxy' or 'blocked', NEVER 'direct'.
      const claudeEntries = network.snapshot().entries.filter((e) => e.host === 'api.anthropic.com')
      expect(claudeEntries.length).toBeGreaterThan(0)
      expect(claudeEntries.every((e) => e.route === 'proxy' || e.route === 'blocked')).toBe(true)

      // 6. Restart proxy in normal mode on same port -> guard auto-recovers and traffic resumes!
      mockProxy.mode = 'normal'
      await withTimeout(mockProxy.start(proxyPort), 'mockProxy.restart')
      await vi.waitFor(() => expect(network.claudeProxyGuardState().blocked).toBe(false))
      expect(network.claudeProxyGuardState().recoveredAt).not.toBeNull()

      const conn3 = await withTimeout(
        openConnectThroughLocalProxy(claudeEndpoint!, 'api.anthropic.com:443'),
        'conn3 connect'
      )
      expect(conn3.statusCode).toBe(200)
      const reply3 = await withTimeout(
        new Promise<string>((resolve, reject) => {
          conn3.socket.once('data', (buf) => resolve(buf.toString('utf8')))
          conn3.socket.once('error', reject)
          conn3.socket.write('after-recovery')
        }),
        'reply3'
      )
      expect(reply3).toBe('echo:after-recovery')
      conn3.socket.destroy()
    } finally {
      await network.close()
      await mockProxy.stop()
      for (const s of echoSockets) {
        s.destroy()
      }
      await new Promise<void>((r) => echoServer.close(() => r()))
      await rm(dir, { recursive: true, force: true })
    }
  })

  it.each(['proxy-unreachable', 'frequent-ip-change', 'country-jump'])(
    'cuts the active tunnel on %s',
    async (reason) => {
      let ip = '192.0.2.1'
      let country = 'US'
      const egressGuard = new ClaudeEgressGuard({
        normalTtlMs: 0,
        probeEgress: async () => ({ ip, country, dnsCountry: country })
      })
      const dir = await mkdtemp(join(tmpdir(), 'tavro-claude-port-close-'))
      const settingsPath = join(dir, 'managed-network-settings.json')
      const echoServer = createTcpServer((s) => s.pipe(s))
      await new Promise<void>((r) => echoServer.listen(0, '127.0.0.1', r))
      const echoPort = (echoServer.address() as AddressInfo).port
      const mockProxy = new ControllableMockProxy(echoPort)
      const proxyUrl = await mockProxy.start()

      const network = new NetworkService(settingsPath, {
        claudeProxyStallGuard: {
          connectHandshakeTimeoutMs: 250,
          firstByteStallTimeoutMs: 500,
          egressGuard,
          activeProbeIntervalMs: 80,
          recoveryProbeIntervalMs: 100,
          probeTimeoutMs: 100
        }
      })

      try {
        await network.start()
        await network.saveSettings({
          revision: 0,
          settings: {
            strictProxy: false,
            proxyUrl: '',
            blockedHosts: [],
            claudeProxy: { mode: 'proxy', url: proxyUrl },
            claudeProcessGuard: true,
            claudeTelemetryBlock: true,
            claudeIpLockPolicy: 'region-only'
          }
        })

        const claudeEndpoint = network.channelProxyUrl('claude')!
        const conn = await openConnectThroughLocalProxy(claudeEndpoint, 'api.anthropic.com:443')
        expect(conn.statusCode).toBe(200)
        const closed = new Promise<void>((resolve) => conn.socket.once('close', () => resolve()))

        if (reason === 'proxy-unreachable') {
          await mockProxy.stop()
        } else {
          if (reason === 'frequent-ip-change') {
            ip = '192.0.2.2'
            const second = await openConnectThroughLocalProxy(
              claudeEndpoint,
              'api.anthropic.com:443'
            )
            expect(second.statusCode).toBe(200)
            second.socket.destroy()
          } else {
            country = 'SG'
          }
          ip = '192.0.2.3'
        }
        await vi.waitFor(() => expect(network.claudeProxyGuardState().blocked).toBe(true))
        expect(network.claudeProxyGuardState().reason).toBe(reason)
        if (reason !== 'proxy-unreachable') {
          expect(network.claudeProxyGuardState().recentBlockedRequests).toContainEqual(
            expect.objectContaining({ kind: 'tunnel_cut', reasonCode: reason })
          )
          const denied = await openConnectThroughLocalProxy(claudeEndpoint, 'api.anthropic.com:443')
          denied.socket.destroy()
          expect(denied.statusCode).toBe(503)
          expect(network.claudeProxyGuardState().recentBlockedRequests[0]).toMatchObject({
            kind: 'connect',
            reasonCode: reason
          })
        }
        await closed
      } finally {
        await network.close()
        await mockProxy.stop()
        await new Promise<void>((r) => echoServer.close(() => r()))
        await rm(dir, { recursive: true, force: true })
      }
    }
  )

  it('does not falsely trip on slow plain-HTTP thinking response when local proxy is responsive, and returns 503 when local proxy is truly stalled', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tavro-claude-slow-http-'))
    const settingsPath = join(dir, 'managed-network-settings.json')
    const httpSockets = new Set<Socket>()
    let delayMs = 300
    const secondRequest = Promise.withResolvers<void>()
    const slowHttpOrigin = createTcpServer((socket) => {
      httpSockets.add(socket)
      socket.once('close', () => httpSockets.delete(socket))
      socket.once('data', () => {
        if (delayMs === 2_000) {
          secondRequest.resolve()
        }
        const timer = setTimeout(() => {
          if (!socket.destroyed) {
            socket.end(
              'HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nContent-Length: 22\r\nConnection: close\r\n\r\nslow-thinking-complete'
            )
          }
        }, delayMs)
        timer.unref?.()
      })
    })
    await new Promise<void>((r) => slowHttpOrigin.listen(0, '127.0.0.1', r))
    const originPort = (slowHttpOrigin.address() as AddressInfo).port

    const mockProxy = new ControllableMockProxy(originPort)
    const proxyUrl = await mockProxy.start()

    const sendPlainHttpThroughLocalProxy = async (
      proxyEndpoint: string,
      targetUrl: string
    ): Promise<{ statusCode: number; body: string }> => {
      const url = new URL(proxyEndpoint)
      const lines = [
        `GET ${targetUrl} HTTP/1.1`,
        `Host: ${new URL(targetUrl).host}`,
        'Connection: close'
      ]
      if (url.username || url.password) {
        const auth = Buffer.from(
          `${decodeURIComponent(url.username)}:${decodeURIComponent(url.password)}`
        ).toString('base64')
        lines.push(`Proxy-Authorization: Basic ${auth}`)
      }
      lines.push('', '')
      return new Promise((resolve, reject) => {
        const socket = netConnect(Number(url.port), url.hostname)
        let raw = Buffer.alloc(0)
        socket.on('data', (chunk) => {
          raw = Buffer.concat([raw, chunk])
        })
        socket.once('error', reject)
        socket.once('end', () => {
          const text = raw.toString('utf8')
          const [head = '', body = ''] = text.split('\r\n\r\n')
          const statusCode = Number((head.split('\r\n')[0] ?? '').split(' ')[1] ?? 0)
          resolve({ statusCode, body })
        })
        socket.once('connect', () => socket.write(lines.join('\r\n')))
      })
    }

    const network = new NetworkService(settingsPath, {
      claudeProxyStallGuard: {
        connectHandshakeTimeoutMs: 250,
        firstByteStallTimeoutMs: 120,
        activeProbeIntervalMs: 500,
        recoveryProbeIntervalMs: 150,
        probeTimeoutMs: 120,
        stallCooldownMs: 300
      }
    })

    try {
      await network.start()
      await network.saveSettings({
        revision: 0,
        settings: {
          strictProxy: false,
          proxyUrl: '',
          blockedHosts: [],
          claudeProxy: { mode: 'proxy', url: proxyUrl },
          claudeProcessGuard: true,
          claudeTelemetryBlock: true
        }
      })

      const claudeEndpoint = network.channelProxyUrl('claude')!

      // 1. Slow upstream HTTP response (300ms > 120ms firstByteStallTimeoutMs) with healthy local proxy:
      // Must NOT falsely trip stall guard and must return the complete 200 response!
      const slowResult = await withTimeout(
        sendPlainHttpThroughLocalProxy(claudeEndpoint, 'http://api.anthropic.com/v1/messages'),
        'slow plain HTTP response',
        3_000
      )
      expect(slowResult.statusCode).toBe(200)
      expect(slowResult.body).toBe('slow-thinking-complete')
      expect(network.claudeProxyGuardState().blocked).toBe(false)

      // 2. Now simulate local proxy freezing while plain HTTP request is in flight:
      // Probe confirms local proxy is unresponsive -> writes 503 cleanly and trips proxy-stalled.
      delayMs = 2_000
      const pendingRequest = sendPlainHttpThroughLocalProxy(
        claudeEndpoint,
        'http://api.anthropic.com/v1/messages'
      )
      await withTimeout(secondRequest.promise, 'origin received second request')
      mockProxy.mode = 'blackhole-connect'
      const stalledResult = await withTimeout(pendingRequest, 'stalled plain HTTP 503', 3_000)
      expect(stalledResult.statusCode).toBe(503)
      await vi.waitFor(() => expect(network.claudeProxyGuardState().blocked).toBe(true))
      expect(network.claudeProxyGuardState().reason).toBe('proxy-stalled')
      const stateAfterStall = network.claudeProxyGuardState()
      expect(stateAfterStall.blockedCount).toBeGreaterThanOrEqual(1)
      expect(stateAfterStall.recentBlockedRequests[0]?.host).toBe('api.anthropic.com')
      expect(stateAfterStall.recentBlockedRequests[0]?.kind).toBe('tunnel_cut')
    } finally {
      await network.close()
      await mockProxy.stop()
      for (const s of httpSockets) {
        s.destroy()
      }
      await new Promise<void>((r) => slowHttpOrigin.close(() => r()))
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('records blocked requests and cut tunnels with 50-item cap, credential redaction, and clearBlockedLog', () => {
    let clock = 1_700_000_000_000
    const guard = new ClaudeProxyStallGuard({
      resolveProxyEndpoint: async () => 'http://alice:super-secret@127.0.0.1:7890',
      isProtectionEnabled: () => true,
      onTrip: () => {},
      now: () => {
        clock += 1_000
        return clock
      }
    })

    // Sanitize proxy URLs with embedded credentials
    expect(sanitizeProxyUrl('http://alice:super-secret@127.0.0.1:7890')).toBe(
      'http://127.0.0.1:7890'
    )
    expect(sanitizeProxyUrl('socks5://user:pass@127.0.0.1:1080')).toBe('socks5://127.0.0.1:1080')
    expect(sanitizeProxyUrl('user:pass@127.0.0.1:7890')).toBe('127.0.0.1:7890')

    // 1. Trip with an initial blocked request carrying credentials in proxyUrl
    guard.trip('proxy-unreachable', 'http://alice:super-secret@127.0.0.1:7890', {
      host: 'api.anthropic.com',
      port: 443,
      kind: 'connect',
      method: 'CONNECT',
      proxyUrl: 'http://alice:super-secret@127.0.0.1:7890'
    })

    // 2. Record an active tunnel cut
    guard.recordTunnelCut({
      host: 'claude.ai',
      port: 443,
      proxyUrl: 'http://alice:super-secret@127.0.0.1:7890'
    })

    // 3. Record 55 additional blocked requests via assertAllowed -> verify 50-entry ring buffer cap
    for (let i = 1; i <= 55; i += 1) {
      expect(() =>
        guard.assertAllowed({
          host: `req-${i}.anthropic.com`,
          port: 443,
          kind: i % 3 === 0 ? 'websocket' : i % 2 === 0 ? 'http' : 'connect',
          method: i % 2 === 0 ? 'POST' : 'CONNECT',
          proxyUrl: 'http://bob:hidden-pass@127.0.0.1:7890'
        })
      ).toThrow()
    }

    const snap = guard.snapshot()
    expect(snap.proxyEndpoint).toBe('http://127.0.0.1:7890')
    expect(snap.blockedCount).toBe(57)
    expect(snap.recentBlockedRequests).toHaveLength(MAX_RECENT_BLOCKED_REQUESTS)
    // Newest entry is first
    expect(snap.recentBlockedRequests[0]?.host).toBe('req-55.anthropic.com')
    expect(snap.recentBlockedRequests[49]?.host).toBe('req-6.anthropic.com')
    // No credentials leaked anywhere
    for (const item of snap.recentBlockedRequests) {
      expect(item.proxyUrl).toBe('http://127.0.0.1:7890')
      expect(item.proxyUrl).not.toMatch(/alice|bob|super-secret|hidden-pass/)
      expect(item.reasonMessage).toBe('代理已断开或未响应')
    }

    // 4. Clearing blocked log resets list & count and notifies subscribers
    const subscriber = vi.fn()
    guard.subscribe(subscriber)
    const cleared = guard.clearBlockedLog()
    expect(cleared.blockedCount).toBe(0)
    expect(cleared.recentBlockedRequests).toEqual([])
    expect(subscriber).toHaveBeenCalledTimes(1)
    expect(subscriber.mock.calls[0]?.[0].recentBlockedRequests).toEqual([])

    guard.dispose()
  })

  it('keeps the guard closed when only the previous proxy passed the recovery probe', async () => {
    const previous = 'http://127.0.0.1:7890'
    const current = 'http://127.0.0.1:7891'
    let proxy = previous
    const started = Promise.withResolvers<void>()
    const result = Promise.withResolvers<{ responsive: boolean }>()
    const guard = new ClaudeProxyStallGuard({
      resolveProxyEndpoint: async () => proxy,
      isProtectionEnabled: () => true,
      onTrip: () => {},
      probeProxy: async (endpoint) => {
        if (endpoint === previous) {
          started.resolve()
          return result.promise
        }
        return { responsive: false }
      }
    })
    try {
      guard.trip('proxy-unreachable', previous)
      const recovery = guard.checkRecoveryNow()
      await started.promise
      proxy = current
      guard.onProxyConfigChanged()
      result.resolve({ responsive: true })
      expect((await recovery).blocked).toBe(true)
      expect((await guard.checkRecoveryNow()).blocked).toBe(true)
      expect(() => guard.assertAllowed()).toThrow()
    } finally {
      guard.dispose()
    }
  })

  it('switches recovery polling from 2s to 60s when transitioning from connectivity block to egress jump block, and back to 2s if proxy drops again', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(1_700_000_000_000)
    let proxyUp = true
    let egress = { ip: '198.51.100.1', country: 'US', dnsCountry: 'US' }
    const probeEgress = vi.fn(async () => ({ ...egress }))
    const guard = new ClaudeProxyStallGuard({
      resolveProxyEndpoint: async () => 'http://127.0.0.1:7890',
      isProtectionEnabled: () => true,
      onTrip: () => {},
      now: () => Date.now(),
      probeProxy: async () => ({ responsive: proxyUp }),
      probeEgress
    })

    try {
      // Establish baseline US exit.
      await guard.assertEgressAllowed('http://127.0.0.1:7890')
      expect(probeEgress).toHaveBeenCalledTimes(1)

      // Trip connectivity block -> starts 2s recovery timer.
      proxyUp = false
      guard.trip('proxy-unreachable', 'http://127.0.0.1:7890')
      await vi.advanceTimersByTimeAsync(2_000)
      expect(probeEgress).toHaveBeenCalledTimes(1)

      // Proxy recovers on a different country -> transitions to country-jump and switches timer to 60s.
      proxyUp = true
      egress = { ip: '203.0.113.2', country: 'JP', dnsCountry: 'JP' }
      await vi.advanceTimersByTimeAsync(2_000)
      expect(guard.snapshot().blocked).toBe(true)
      expect(guard.snapshot().reason).toBe('country-jump')
      expect(probeEgress).toHaveBeenCalledTimes(2)

      // Must NOT poll every 2s during the 30-minute stability observation window.
      await vi.advanceTimersByTimeAsync(30_000)
      expect(probeEgress).toHaveBeenCalledTimes(2)

      // Fires at the 60s interval.
      await vi.advanceTimersByTimeAsync(30_000)
      expect(probeEgress).toHaveBeenCalledTimes(3)

      // If proxy drops again while blocked for egress, switches back to 2s connectivity polling.
      proxyUp = false
      await vi.advanceTimersByTimeAsync(60_000)
      expect(probeEgress).toHaveBeenCalledTimes(3)

      proxyUp = true
      await vi.advanceTimersByTimeAsync(2_000)
      expect(probeEgress).toHaveBeenCalledTimes(4)
    } finally {
      guard.dispose()
      vi.useRealTimers()
    }
  })
})
