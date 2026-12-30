import { mkdtemp, rm } from 'node:fs/promises'
import { once } from 'node:events'
import { createServer, type Server } from 'node:http'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type * as NodeDns from 'node:dns'
import type * as NodeDnsPromises from 'node:dns/promises'
import { app } from 'electron'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import WebSocket, { WebSocketServer } from 'ws'
import { defaultAddressLookup } from '../../bots/tool-oauth/oauth-endpoint-address'
import { fetchLinkPreviewResource } from '../../link-preview/link-preview-page-fetch'
import { claudeDohResolver } from './claude-doh-resolver'
import { configureManagedNetworkDesktop, getManagedNetwork } from './network-desktop'
import { protectedTunnelAgent } from './protected-tunnel-agent'

const systemDns = vi.hoisted((): { names: string[] } => ({ names: [] }))
vi.mock('electron', () => ({
  app: { commandLine: { appendSwitch() {} }, on() {}, once() {}, isReady: () => false }
}))
vi.mock('node:dns', async (importOriginal) => ({
  ...(await importOriginal<typeof NodeDns>()),
  lookup: (name: string, _options: unknown, callback: (error: Error) => void) => {
    systemDns.names.push(name)
    callback(new Error('system DNS used'))
  }
}))
vi.mock('node:dns/promises', async (importOriginal) => ({
  ...(await importOriginal<typeof NodeDnsPromises>()),
  lookup: async (name: string) => {
    systemDns.names.push(name)
    throw new Error('system DNS used')
  }
}))

function port(server: Server): number {
  const address = server.address()
  if (!address || typeof address === 'string') {
    throw new Error('Missing loopback port')
  }
  return address.port
}
let directory: string
let origin: Server
let sockets: WebSocketServer
let upstream: Server
let dialed: string[]

beforeEach(async () => {
  systemDns.names.length = 0
  dialed = []
  directory = await mkdtemp(join(tmpdir(), 'tavro-tunnel-agent-'))
  origin = createServer((_, response) =>
    response.setHeader('content-type', 'text/html').end('<title>through proxy</title>')
  )
  sockets = new WebSocketServer({ server: origin })
  sockets.on('connection', (socket) => socket.send('hello'))
  upstream = createServer()
  // Whatever name or address is asked for, the fake proxy answers with the local origin.
  upstream.on('connect', (request, client) => {
    dialed.push(request.url ?? '')
    const server = connect(port(origin), '127.0.0.1', () => {
      client.write('HTTP/1.1 200 OK\r\n\r\n')
      server.pipe(client).pipe(server)
    })
    server.on('error', () => client.destroy())
    client.on('error', () => server.destroy())
  })
  await Promise.all(
    [origin, upstream].map((server) => once(server.listen(0, '127.0.0.1'), 'listening'))
  )
  configureManagedNetworkDesktop(app, directory)
  const proxyUrl = `http://127.0.0.1:${port(upstream)}`
  await getManagedNetwork().start()
  await getManagedNetwork().saveSettings({
    revision: 0,
    settings: {
      strictProxy: true,
      proxyUrl,
      blockedHosts: [],
      claudeProxy: { mode: 'proxy', url: proxyUrl }
    }
  })
})

afterEach(async () => {
  vi.restoreAllMocks()
  await getManagedNetwork().close()
  sockets.close()
  for (const server of [origin, upstream]) {
    server.closeAllConnections()
    server.close()
  }
  await rm(directory, { recursive: true, force: true })
})

const preview = () =>
  fetchLinkPreviewResource('http://preview.example/', {
    kind: 'page',
    mimeTypes: new Set(['text/html']),
    maxBytes: 1024,
    signal: AbortSignal.timeout(5_000)
  })

test('a link preview dials the guarded address through the proxy and never asks system DNS', async () => {
  vi.spyOn(claudeDohResolver, 'resolveAll').mockResolvedValue(['93.184.215.14'])
  expect((await preview())?.body.toString()).toBe('<title>through proxy</title>')
  expect(dialed).toEqual(['93.184.215.14:80'])
  expect(systemDns.names).toEqual([])
})

test('a link preview still refuses a name with any internal address', async () => {
  vi.spyOn(claudeDohResolver, 'resolveAll').mockResolvedValue(['93.184.215.14', '192.168.1.1'])
  expect(await preview()).toBeNull()
  expect(dialed).toEqual([])
})

test('a WebSocket goes through the proxy by name', async () => {
  const url = 'ws://relay.example/'
  const socket = new WebSocket(url, { agent: protectedTunnelAgent(new URL(url)) })
  const [message] = await once(socket, 'message')
  socket.terminate()
  expect(String(message)).toBe('hello')
  expect(dialed).toEqual(['relay.example:80'])
  expect(systemDns.names).toEqual([])
})

test('a WebSocket fails instead of dialing directly once the proxy is gone', async () => {
  await getManagedNetwork().close()
  const url = 'ws://relay.example/'
  const socket = new WebSocket(url, { agent: protectedTunnelAgent(new URL(url)) })
  await once(socket, 'error')
  expect(dialed).toEqual([])
  expect(systemDns.names).toEqual([])
})

test('sign-in address checks look names up inside the proxy and fail closed', async () => {
  const resolveAll = vi.spyOn(claudeDohResolver, 'resolveAll').mockResolvedValue(['10.0.0.8'])
  expect(await defaultAddressLookup('auth.example')).toEqual(['10.0.0.8'])
  expect(await defaultAddressLookup('localhost')).toEqual([])
  resolveAll.mockResolvedValue([])
  await expect(defaultAddressLookup('auth.example')).rejects.toThrow('No address')
  expect(systemDns.names).toEqual([])
})
