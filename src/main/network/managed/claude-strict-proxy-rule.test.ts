import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { once } from 'node:events'
import { createServer, request, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import type { ManagedNetworkSettings } from '../../../shared/network/managed-network'
import { NetworkService } from './network-service'

const DEAD_PROXY = 'http://127.0.0.1:1'
let directory: string
let path: string
let upstream: Server
let proxyUrl: string
let forwarded: string[]
let network: NetworkService

const open = (): NetworkService =>
  new NetworkService(path, {
    claudeProxyStallGuard: {
      probeEgress: async () => null,
      probeProxy: async (url) => ({ responsive: url !== DEAD_PROXY })
    }
  })

const save = (settings: Partial<ManagedNetworkSettings>) => {
  const { revision, settings: current } = network.settingsSnapshot()
  return network.saveSettings({ revision, settings: { ...current, ...settings } })
}

/** Opens an encrypted tunnel the way Claude does; 200 only if the upstream proxy accepted it. */
async function send(channel: 'claude' | 'executor', host: string): Promise<number> {
  const endpoint = new URL(network.channelProxyUrl(channel) ?? '')
  const credentials = `${decodeURIComponent(endpoint.username)}:${decodeURIComponent(endpoint.password)}`
  const outgoing = request({
    host: endpoint.hostname,
    port: endpoint.port,
    method: 'CONNECT',
    path: `${host}:443`,
    headers: { 'proxy-authorization': `Basic ${Buffer.from(credentials).toString('base64')}` }
  })
  outgoing.end()
  const [response] = await Promise.race([once(outgoing, 'connect'), once(outgoing, 'response')])
  response.socket.destroy()
  return response.statusCode
}

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'tavro-claude-strict-'))
  path = join(directory, 'managed-network-settings.json')
  forwarded = []
  upstream = createServer()
  upstream.on('connect', (incoming, socket) => {
    forwarded.push(incoming.url ?? '')
    socket.on('error', () => {})
    socket.write('HTTP/1.1 200 OK\r\n\r\n')
  })
  await once(upstream.listen(0, '127.0.0.1'), 'listening')
  const address = upstream.address()
  if (!address || typeof address === 'string') {
    throw new Error('Missing loopback port')
  }
  proxyUrl = `http://127.0.0.1:${address.port}`
  network = open()
  await network.start()
  await save({ strictProxy: true, proxyUrl, claudeProxy: { mode: 'proxy', url: proxyUrl } })
})

afterEach(async () => {
  await network.close()
  upstream.closeAllConnections()
  upstream.close()
  await rm(directory, { recursive: true, force: true })
})

test.each(['proxy', 'auto', 'inherit', 'direct'] as const)(
  'with strict proxy off, no Claude request leaves in %s mode',
  async (mode) => {
    expect(await send('claude', 'api.anthropic.com')).toBe(200)
    forwarded.length = 0
    await save({ strictProxy: false, claudeProxy: { mode, url: mode === 'proxy' ? proxyUrl : '' } })
    expect(network.claudeProxyGuardState()).toMatchObject({
      blocked: true,
      reason: 'strict-proxy-off'
    })
    expect(await send('claude', 'api.anthropic.com')).not.toBe(200)
    // A third-party provider used by Claude, and a `claude` typed into a plain terminal.
    expect(await send('claude', 'provider.example')).not.toBe(200)
    expect(await send('executor', 'api.anthropic.com')).not.toBe(200)
    expect(() => network.claudeStrictProxy.assertMet()).toThrow('严格代理未开启')
    expect(forwarded).toEqual([])
  }
)

test('no recovery path lifts the block while strict proxy is off', async () => {
  await save({ strictProxy: false })
  await network.recheckClaudeProxyGuard()
  await network.trustClaudeProxyEgress()
  await network.switchClaudeProxyToSystem(proxyUrl)
  network.handleSystemSuspend()
  await network.handleSystemResume()
  expect(network.claudeProxyGuardState().reason).toBe('strict-proxy-off')
  expect(await send('claude', 'api.anthropic.com')).not.toBe(200)
  expect(forwarded).toEqual([])
})

test('Claude resumes only once strict proxy is on and its proxy answers', async () => {
  await save({ strictProxy: false })
  await save({
    strictProxy: true,
    proxyUrl: DEAD_PROXY,
    claudeProxy: { mode: 'proxy', url: DEAD_PROXY }
  })
  await network.recheckClaudeProxyGuard()
  expect(network.claudeProxyGuardState()).toMatchObject({
    blocked: true,
    reason: 'proxy-unreachable'
  })
  await save({ proxyUrl, claudeProxy: { mode: 'proxy', url: proxyUrl } })
  await network.recheckClaudeProxyGuard()
  expect(network.claudeProxyGuardState().blocked).toBe(false)
  expect(await send('claude', 'api.anthropic.com')).toBe(200)
})

test('the block survives a restart, lost settings, and a damaged rule file', async () => {
  const rulePath = join(directory, 'claude-strict-proxy-requirement.json')
  expect(JSON.parse(await readFile(rulePath, 'utf8'))).toEqual({ required: true })
  for (const damage of [
    () => save({ strictProxy: false }).then(() => undefined),
    () => rm(path),
    () => writeFile(rulePath, '{')
  ]) {
    await damage()
    await network.close()
    network = open()
    expect(network.claudeProxyGuardState().reason).toBe('strict-proxy-off')
    expect(() => network.claudeStrictProxy.assertMet()).toThrow()
  }
})

test('only an explicit choice lifts the rule, and it stays lifted', async () => {
  await save({ strictProxy: false })
  await network.claudeStrictProxy.setRequired(false)
  await network.recheckClaudeProxyGuard()
  expect(await send('claude', 'api.anthropic.com')).toBe(200)
  await save({ strictProxy: true })
  await save({ strictProxy: false })
  expect(network.claudeStrictProxy.required).toBe(false)
})

test('a profile that never used strict proxy is not affected', async () => {
  await network.close()
  await rm(directory, { recursive: true, force: true })
  network = open()
  expect(network.claudeStrictProxy.required).toBe(false)
  expect(network.claudeProxyGuardState().blocked).toBe(false)
})
