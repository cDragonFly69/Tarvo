import { mkdtemp, rm } from 'node:fs/promises'
import { request } from 'node:http'
import * as nodeHttp from 'node:http'
import { connect, type Server } from 'node:net'
import { networkInterfaces, tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { NetworkService } from './network-service'

function listen(server: Server, host = '127.0.0.1'): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, host, () => {
      const address = server.address()
      if (!address || typeof address === 'string') {
        reject(new Error('Test server did not bind a TCP port.'))
        return
      }
      resolve(address.port)
    })
  })
}

function closeServer(server: Server): Promise<void> {
  return new Promise((resolve) => server.close(() => resolve()))
}

function requestThroughProxy(
  proxyEndpoint: string,
  targetUrl: string,
  headers: Record<string, string> = {}
): Promise<{ status: number | undefined; body: string }> {
  const proxy = new URL(proxyEndpoint)
  const target = new URL(targetUrl)
  return new Promise((resolve, reject) => {
    const outgoing = request(
      {
        host: proxy.hostname,
        port: proxy.port,
        method: 'GET',
        path: targetUrl,
        headers: { host: target.host, connection: 'close', ...headers }
      },
      (response) => {
        const chunks: Buffer[] = []
        response.on('data', (chunk) => chunks.push(Buffer.from(chunk)))
        response.on('end', () =>
          resolve({
            status: response.statusCode,
            body: Buffer.concat(chunks).toString('utf8')
          })
        )
      }
    )
    outgoing.on('error', reject)
    outgoing.end()
  })
}

function firstLanAddress(): string | undefined {
  for (const entries of Object.values(networkInterfaces())) {
    for (const entry of entries ?? []) {
      if (entry.family === 'IPv4' && !entry.internal) {
        return entry.address
      }
    }
  }
  return undefined
}

test('capture channels record labelled direct traffic when strict protection is off without leaking request secrets', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'tavro-network-capture-'))
  const network = new NetworkService(join(directory, 'network.json'), {
    proxySettings: () => null,
    env: {},
    systemProxy: async () => ({ kind: 'none' }),
    attributeOwners: false
  })
  const target = nodeHttp.createServer((_request, response) => {
    response.writeHead(200, { 'content-type': 'text/plain' })
    response.end('capture-ok')
  })
  try {
    const targetPort = await listen(target)
    await network.start()
    expect(network.protectionActive).toBe(false)
    for (const channel of ['app', 'agy', 'deepseek', 'codex'] as const) {
      const endpoint = network.channelEndpoint(channel)
      expect(endpoint).toBeTruthy()
      const result = await requestThroughProxy(
        endpoint!,
        `http://127.0.0.1:${targetPort}/private/path?token=fixture-secret`,
        { authorization: 'Bearer fixture-secret', cookie: 'session=fixture-secret' }
      )
      expect(result).toEqual({ status: 200, body: 'capture-ok' })
    }
    await new Promise((resolve) => setTimeout(resolve, 20))
    const snapshot = network.snapshot()
    const entries = snapshot.entries
    expect(entries).toHaveLength(4)
    expect(entries.find((entry) => entry.processName === 'agy')).toMatchObject({
      source: 'executor',
      host: '127.0.0.1',
      port: String(targetPort),
      route: 'direct',
      routeEvidence: 'connection',
      state: 'completed',
      processName: 'agy'
    })
    expect(entries.find((entry) => entry.processName === 'DeepSeek')?.processName).toBe('DeepSeek')
    expect(entries.find((entry) => entry.processName === 'Codex')?.processName).toBe('Codex')
    const appEntry = entries.find((entry) => entry.source === 'app')
    expect(appEntry).toMatchObject({ route: 'direct', state: 'completed' })
    expect(appEntry!.bytesSent).toBeGreaterThan(0)
    expect(appEntry!.bytesReceived).toBeGreaterThan(0)
    const serialized = JSON.stringify(snapshot)
    expect(serialized).not.toContain('fixture-secret')
    expect(serialized).not.toContain('/private/path')
    expect(serialized).not.toContain('authorization')
    expect(serialized).not.toContain('cookie')
  } finally {
    await network.close()
    await closeServer(target)
    await rm(directory, { recursive: true, force: true })
  }
})

test('capture forwards through the configured upstream proxy and records proxy route without credentials', async () => {
  const lanAddress = firstLanAddress()
  if (!lanAddress) {
    return
  }
  const directory = await mkdtemp(join(tmpdir(), 'tavro-network-capture-proxy-'))
  const target = nodeHttp.createServer((_request, response) => {
    response.writeHead(200)
    response.end('upstream-ok')
  })
  const upstream = nodeHttp.createServer()
  let upstreamConnects = 0
  upstream.on('connect', (request, clientSocket, head) => {
    upstreamConnects += 1
    const [host, port] = (request.url ?? '').split(':')
    const upstreamSocket = connect({ host: host ?? '127.0.0.1', port: Number(port) }, () => {
      clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
      if (head.length) {
        upstreamSocket.write(head)
      }
      upstreamSocket.pipe(clientSocket)
      clientSocket.pipe(upstreamSocket)
    })
    upstreamSocket.on('error', () => clientSocket.destroy())
    clientSocket.on('error', () => upstreamSocket.destroy())
  })
  let proxyUrl = ''
  const network = new NetworkService(join(directory, 'network.json'), {
    proxySettings: () => ({ httpProxyUrl: proxyUrl, httpProxyBypassRules: '' }),
    env: {},
    systemProxy: async () => ({ kind: 'none' }),
    attributeOwners: false
  })
  try {
    const [targetPort, upstreamPort] = await Promise.all([
      listen(target, '0.0.0.0'),
      listen(upstream)
    ])
    proxyUrl = `http://capture-user:capture-secret@127.0.0.1:${upstreamPort}`
    await network.start()
    const endpoint = network.channelEndpoint('codex')
    expect(endpoint).toBeTruthy()
    const result = await requestThroughProxy(endpoint!, `http://${lanAddress}:${targetPort}/models`)
    expect(result).toEqual({ status: 200, body: 'upstream-ok' })
    expect(upstreamConnects).toBeGreaterThan(0)
    const entry = network.snapshot().entries.find((item) => item.source === 'executor')
    expect(entry).toMatchObject({
      host: lanAddress,
      processName: 'Codex',
      route: 'proxy',
      proxyEndpoint: `http://127.0.0.1:${upstreamPort}`,
      routeEvidence: 'connection',
      state: 'completed'
    })
    expect(JSON.stringify(network.snapshot())).not.toContain('capture-secret')
  } finally {
    await network.close()
    await closeServer(target)
    await closeServer(upstream)
    await rm(directory, { recursive: true, force: true })
  }
})

test('blocked hosts are refused in capture mode and recorded as blocked', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'tavro-network-capture-block-'))
  const network = new NetworkService(join(directory, 'network.json'), {
    proxySettings: () => null,
    env: {},
    systemProxy: async () => ({ kind: 'none' }),
    attributeOwners: false
  })
  try {
    await network.start()
    const defaults = network.settingsSnapshot()
    await network.saveSettings({
      revision: defaults.revision,
      settings: {
        ...defaults.settings,
        blockedHosts: ['blocked.invalid'],
        claudeProxy: { mode: 'inherit', url: '' }
      }
    })
    const endpoint = network.channelEndpoint('app')
    const result = await requestThroughProxy(endpoint!, 'http://blocked.invalid:80/')
    expect(result.status).toBe(403)
    const entry = network.snapshot().entries.find((item) => item.host === 'blocked.invalid')
    expect(entry).toMatchObject({ route: 'blocked', state: 'blocked' })
  } finally {
    await network.close()
    await rm(directory, { recursive: true, force: true })
  }
})

test('main-process global fetch capture routes non-loopback HTTP through the app capture endpoint', async () => {
  if (process.versions.bun) {
    // Vitest's Bun runtime does not implement Node's global proxy dispatcher.
    return
  }
  const lanAddress = firstLanAddress()
  const setter = (
    nodeHttp as unknown as {
      setGlobalProxyFromEnv?: (env: Record<string, string>) => () => void
    }
  ).setGlobalProxyFromEnv
  if (!lanAddress || typeof setter !== 'function') {
    return
  }
  const directory = await mkdtemp(join(tmpdir(), 'tavro-network-capture-fetch-'))
  const server = nodeHttp.createServer((_request, response) => response.end('main-fetch-ok'))
  const network = new NetworkService(join(directory, 'network.json'), {
    proxySettings: () => null,
    env: {},
    systemProxy: async () => ({ kind: 'none' }),
    attributeOwners: false
  })
  let restore: (() => void) | undefined
  try {
    await network.start()
    const port = await new Promise<number>((resolve) => {
      server.listen(0, '0.0.0.0', () => {
        const address = server.address()
        resolve(typeof address === 'object' && address ? address.port : 0)
      })
    })
    const endpoint = network.channelEndpoint('app')!
    restore = setter({
      HTTP_PROXY: endpoint,
      HTTPS_PROXY: endpoint,
      http_proxy: endpoint,
      https_proxy: endpoint,
      NO_PROXY: 'localhost,127.0.0.1,::1',
      no_proxy: 'localhost,127.0.0.1,::1'
    })
    const response = await fetch(`http://${lanAddress}:${port}/main-process`)
    expect(await response.text()).toBe('main-fetch-ok')
    await new Promise((resolve) => setTimeout(resolve, 20))
    const entry = network
      .snapshot()
      .entries.find((item) => item.host === lanAddress && item.port === String(port))
    expect(entry).toMatchObject({ source: 'app', route: 'direct', state: 'completed' })
  } finally {
    restore?.()
    await network.close()
    await new Promise<void>((resolve) => server.close(() => resolve()))
    await rm(directory, { recursive: true, force: true })
  }
})
