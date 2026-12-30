import { EventEmitter } from 'node:events'
import { createServer, type Server } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import {
  connect as netConnect,
  createServer as createTcpServer,
  type AddressInfo,
  type Socket
} from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_EGRESS_PROBE_FAMILY } from '../../security/network-monitor/network-egress-probe'
import { ManagedHttpKeepAlivePool } from './network-http-keepalive-pool'
import { isClaudeOriginHost } from './claude-origin-host'
import { installNetworkLifecycleGuard } from './network-lifecycle-guard'
import { NetworkService } from './network-service'
import {
  connectNetworkTarget,
  DEFAULT_OUTBOUND_IP_FAMILY,
  resolveOutboundIpFamily
} from './network-transport'

const cleanupTasks: (() => Promise<void> | void)[] = []

afterEach(async () => {
  vi.restoreAllMocks()
  while (cleanupTasks.length > 0) {
    const task = cleanupTasks.pop()
    await task?.()
  }
})

describe('Claude network stability P1: IPv4-only, lifecycle guard, and switch teardown', () => {
  it('defaults outbound transport and egress probes to IPv4-only (family: 4)', () => {
    expect(DEFAULT_OUTBOUND_IP_FAMILY).toBe(4)
    expect(DEFAULT_EGRESS_PROBE_FAMILY).toBe(4)
    expect(resolveOutboundIpFamily('api.anthropic.com')).toBe(4)
    expect(resolveOutboundIpFamily('localhost')).toBe(4)
    expect(resolveOutboundIpFamily('127.0.0.1')).toBe(4)
    expect(resolveOutboundIpFamily('::1')).toBeUndefined()
    expect(resolveOutboundIpFamily('[2001:db8::1]')).toBeUndefined()
  })

  it('connects direct and HTTP CONNECT proxy sockets over IPv4 loopback', async () => {
    const tcpServer = createTcpServer((socket) => {
      socket.end('pong')
    })
    await new Promise<void>((resolve) => tcpServer.listen(0, '127.0.0.1', resolve))
    cleanupTasks.push(() => new Promise<void>((resolve) => tcpServer.close(() => resolve())))
    const tcpPort = (tcpServer.address() as AddressInfo).port

    const directSocket = await connectNetworkTarget(
      'localhost',
      tcpPort,
      undefined,
      AbortSignal.timeout(2_000)
    )
    cleanupTasks.push(() => {
      directSocket.destroy()
    })
    expect((directSocket as Socket).remoteFamily).toBe('IPv4')
    expect((directSocket as Socket).remoteAddress).toBe('127.0.0.1')

    let connectSeen = ''
    const proxyServer: Server = createServer()
    proxyServer.on('connect', (req, clientSocket) => {
      connectSeen = req.url ?? ''
      clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
      clientSocket.end()
    })
    await new Promise<void>((resolve) => proxyServer.listen(0, '127.0.0.1', resolve))
    cleanupTasks.push(() => new Promise<void>((resolve) => proxyServer.close(() => resolve())))
    const proxyPort = (proxyServer.address() as AddressInfo).port

    const tunneled = await connectNetworkTarget(
      'api.anthropic.com',
      443,
      `http://localhost:${proxyPort}`,
      AbortSignal.timeout(2_000)
    )
    cleanupTasks.push(() => {
      tunneled.destroy()
    })
    expect(connectSeen).toBe('api.anthropic.com:443')
    expect((tunneled as Socket).remoteFamily).toBe('IPv4')
  })

  it('disconnects external connections on suspend, re-verifies egress on resume, and cleans up listeners', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'tavro-net-guard-'))
    cleanupTasks.push(() => rmSync(dir, { recursive: true, force: true }))
    const service = new NetworkService(path.join(dir, 'settings.json'), {
      claudeProxyStallGuard: { probeProxy: async () => ({ responsive: true }) }
    })
    cleanupTasks.push(() => service.close())
    const current = service.settingsSnapshot()
    await service.saveSettings({
      revision: current.revision,
      settings: {
        ...current.settings,
        claudeProxy: { mode: 'proxy', url: 'http://127.0.0.1:7890' }
      }
    })

    const emitter = new EventEmitter()
    const reverify = Promise.withResolvers<void>()
    const reverifyEgress = vi.fn(() => reverify.promise)

    const dispose = installNetworkLifecycleGuard({
      network: service,
      powerMonitor: emitter,
      reverifyEgress
    })

    expect(service.isSuspended).toBe(false)
    emitter.emit('suspend')
    expect(service.isSuspended).toBe(true)

    emitter.emit('resume')
    expect(reverifyEgress).toHaveBeenCalledTimes(1)
    // Still holding suspended gate until re-verification finishes.
    expect(service.isSuspended).toBe(true)

    reverify.resolve()
    await vi.waitFor(() => {
      expect(service.isSuspended).toBe(false)
    })

    dispose()
    emitter.emit('suspend')
    emitter.emit('resume')
    expect(service.isSuspended).toBe(false)
    expect(reverifyEgress).toHaveBeenCalledTimes(1)
  })

  it('selectively evicts api.anthropic.com and claude.ai keep-alive pools on Claude account switch', () => {
    expect(isClaudeOriginHost('api.anthropic.com')).toBe(true)
    expect(isClaudeOriginHost('claude.ai')).toBe(true)
    expect(isClaudeOriginHost('console.anthropic.com')).toBe(true)
    expect(isClaudeOriginHost('api.openai.com')).toBe(false)

    const pool = new ManagedHttpKeepAlivePool()
    const dummyDial = async () => netConnect({ host: '127.0.0.1', port: 1 })
    pool.acquireAgent('claude\0proxy\0http://127.0.0.1:7890\0api.anthropic.com:443', dummyDial)
    pool.acquireAgent('claude\0proxy\0http://127.0.0.1:7890\0claude.ai:443', dummyDial)
    pool.acquireAgent('app\0proxy\0http://127.0.0.1:7890\0api.github.com:443', dummyDial)

    expect(pool.size).toBe(3)
    const removed = pool.clearMatchingHosts(isClaudeOriginHost)
    expect(removed).toBe(2)
    expect(pool.size).toBe(1)
    pool.clear()
  })
})
