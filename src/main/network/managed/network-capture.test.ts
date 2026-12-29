import { mkdtemp, rm } from 'node:fs/promises'
import { request } from 'node:http'
import * as nodeHttp from 'node:http'
import { connect, type Server } from 'node:net'
import { tmpdir } from 'node:os'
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

function basicAuthorization(proxy: URL): string {
  const username = decodeURIComponent(proxy.username)
  const password = decodeURIComponent(proxy.password)
  return `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`
}

function requestThroughProxy(
  proxyUrl: string,
  targetUrl: string,
  headers: Record<string, string> = {},
  includeAuth = true
): Promise<{ status: number | undefined; body: string }> {
  const proxy = new URL(proxyUrl)
  const target = new URL(targetUrl)
  const proxyHeaders =
    includeAuth && (proxy.username || proxy.password)
      ? { 'proxy-authorization': basicAuthorization(proxy) }
      : {}
  return new Promise((resolve, reject) => {
    const outgoing = request(
      {
        host: proxy.hostname,
        port: proxy.port,
        method: 'GET',
        path: targetUrl,
        headers: {
          host: target.host,
          connection: 'close',
          ...proxyHeaders,
          ...headers
        }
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

function rawConnect(
  proxyUrl: string,
  targetAuthority: string,
  authorization?: string
): Promise<string> {
  const proxy = new URL(proxyUrl)
  return new Promise((resolve, reject) => {
    const socket = connect({ host: proxy.hostname, port: Number(proxy.port) }, () => {
      const headers = [
        `CONNECT ${targetAuthority} HTTP/1.1`,
        `Host: ${targetAuthority}`,
        ...(authorization ? [`Proxy-Authorization: ${authorization}`] : [])
      ]
      socket.write(`${headers.join('\r\n')}\r\n\r\n`)
    })
    let buffer = ''
    socket.on('data', (chunk) => {
      buffer += chunk.toString('latin1')
      if (buffer.includes('\r\n\r\n')) {
        socket.destroy()
        resolve(buffer)
      }
    })
    socket.on('error', reject)
  })
}

test('capture channels record labelled direct traffic when strict protection is off without leaking secrets', async () => {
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
    const passwords: string[] = []
    for (const channel of ['app', 'agy', 'deepseek', 'codex'] as const) {
      const endpoint = network.channelEndpoint(channel)
      const proxyUrl = network.channelProxyUrl(channel)
      expect(endpoint).toBeTruthy()
      expect(endpoint).not.toContain('@')
      expect(proxyUrl).toContain('@')
      expect(proxyUrl).not.toBe(endpoint)
      passwords.push(network.channelCredential(channel)!.password)
      const result = await requestThroughProxy(
        proxyUrl!,
        `http://127.0.0.1:${targetPort}/private/path?token=fixture-secret`,
        { authorization: 'Bearer fixture-secret', cookie: 'session=fixture-secret' }
      )
      expect(result).toEqual({ status: 200, body: 'capture-ok' })
    }
    await expect
      .poll(() => network.snapshot().entries.filter((entry) => entry.state === 'completed'))
      .toHaveLength(4)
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
    for (const password of passwords) {
      expect(serialized).not.toContain(password)
    }
  } finally {
    await network.close()
    await closeServer(target)
    await rm(directory, { recursive: true, force: true })
  }
})

test('capture listeners reject missing or cross-channel auth without forwarding upstream credentials', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'tavro-network-capture-auth-'))
  const upstream = nodeHttp.createServer()
  let upstreamConnects = 0
  upstream.on('connect', (_request, socket) => {
    upstreamConnects += 1
    socket.end()
  })
  const upstreamPort = await listen(upstream)
  const network = new NetworkService(join(directory, 'network.json'), {
    proxySettings: () => ({
      httpProxyUrl: `http://upstream-user:upstream-secret@127.0.0.1:${upstreamPort}`,
      httpProxyBypassRules: ''
    }),
    env: {},
    systemProxy: async () => ({ kind: 'none' }),
    attributeOwners: false
  })
  const target = nodeHttp.createServer((_request, response) => response.end('secret-upstream'))
  let targetHits = 0
  target.on('request', () => {
    targetHits += 1
  })
  try {
    const targetPort = await listen(target)
    await network.start()
    const appProxyUrl = network.channelProxyUrl('app')!
    const browserProxyUrl = network.channelProxyUrl('browser')!
    expect(await requestThroughProxy(appProxyUrl, 'http://example.invalid/', {}, false)).toEqual({
      status: 407,
      body: ''
    })
    const appAuth = basicAuthorization(new URL(appProxyUrl))
    const wrongChannel = await requestThroughProxy(
      browserProxyUrl,
      'http://example.invalid/',
      { 'proxy-authorization': appAuth },
      false
    )
    expect(wrongChannel).toEqual({ status: 407, body: '' })
    const unauthorizedConnect = await rawConnect(appProxyUrl, 'example.invalid:443')
    expect(unauthorizedConnect.startsWith('HTTP/1.1 407')).toBe(true)
    expect(upstreamConnects).toBe(0)
    expect(targetHits).toBe(0)
    expect(network.snapshot().entries).toHaveLength(0)
    const authorizedConnect = await rawConnect(appProxyUrl, `127.0.0.1:${targetPort}`, appAuth)
    expect(authorizedConnect.startsWith('HTTP/1.1 200')).toBe(true)
    await expect
      .poll(() => network.snapshot().entries.some((entry) => entry.protocol === 'CONNECT'))
      .toBe(true)
  } finally {
    await network.close()
    await closeServer(target)
    await closeServer(upstream)
    await rm(directory, { recursive: true, force: true })
  }
})

test('capture forwards through the configured upstream proxy and records proxy route without credentials', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'tavro-network-capture-proxy-'))
  const target = nodeHttp.createServer((_request, response) => {
    response.writeHead(200)
    response.end('upstream-ok')
  })
  const upstream = nodeHttp.createServer()
  let upstreamConnects = 0
  let upstreamAuthorization = ''
  let targetPort = 0
  upstream.on('connect', (request, clientSocket, head) => {
    upstreamConnects += 1
    upstreamAuthorization = String(request.headers['proxy-authorization'] ?? '')
    const upstreamSocket = connect({ host: '127.0.0.1', port: targetPort }, () => {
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
    const upstreamPort = await listen(upstream)
    targetPort = await listen(target)
    proxyUrl = `http://capture-user:capture-secret@127.0.0.1:${upstreamPort}`
    await network.start()
    const proxy = network.channelProxyUrl('codex')
    expect(proxy).toBeTruthy()
    const result = await requestThroughProxy(proxy!, 'http://example.invalid:80/models')
    expect(result).toEqual({ status: 200, body: 'upstream-ok' })
    expect(upstreamConnects).toBeGreaterThan(0)
    expect(upstreamAuthorization).toBe(
      `Basic ${Buffer.from('capture-user:capture-secret').toString('base64')}`
    )
    const entry = network.snapshot().entries.find((item) => item.source === 'executor')
    expect(entry).toMatchObject({
      host: 'example.invalid',
      port: '80',
      processName: 'Codex',
      route: 'proxy',
      proxyEndpoint: `http://127.0.0.1:${upstreamPort}`,
      routeEvidence: 'connection',
      state: 'completed'
    })
    const serialized = JSON.stringify(network.snapshot())
    expect(serialized).not.toContain('capture-secret')
    expect(serialized).not.toContain(network.channelCredential('codex')!.password)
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
    const proxyUrl = network.channelProxyUrl('app')
    const result = await requestThroughProxy(proxyUrl!, 'http://blocked.invalid:80/')
    expect(result.status).toBe(403)
    const entry = network.snapshot().entries.find((item) => item.host === 'blocked.invalid')
    expect(entry).toMatchObject({ route: 'blocked', state: 'blocked' })
  } finally {
    await network.close()
    await rm(directory, { recursive: true, force: true })
  }
})

test('requests addressing a local capture listener through 0.0.0.0 or :: are refused as proxy loops', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'tavro-network-capture-loop-'))
  const network = new NetworkService(join(directory, 'network.json'), {
    proxySettings: () => null,
    env: {},
    systemProxy: async () => ({ kind: 'none' }),
    attributeOwners: false
  })
  try {
    await network.start()
    const proxyUrl = network.channelProxyUrl('app')!
    const proxyPort = new URL(proxyUrl).port
    expect(network.ownsEndpoint(`http://0.0.0.0:${proxyPort}`)).toBe(true)
    expect(network.ownsEndpoint(`http://[::]:${proxyPort}`)).toBe(true)
    expect((await requestThroughProxy(proxyUrl, `http://0.0.0.0:${proxyPort}/self`)).status).toBe(
      502
    )
    expect((await requestThroughProxy(proxyUrl, `http://[::]:${proxyPort}/self`)).status).toBe(502)
    expect(network.snapshot().entries).toHaveLength(0)
  } finally {
    await network.close()
    await rm(directory, { recursive: true, force: true })
  }
})

test('provider routing uses provider semantics rather than display host heuristics', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'tavro-network-capture-routing-'))
  const network = new NetworkService(join(directory, 'network.json'), {
    proxySettings: () => ({
      httpProxyUrl: 'http://127.0.0.1:61001',
      httpProxyBypassRules: ''
    }),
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
        strictProxy: false,
        proxyUrl: '',
        claudeProxy: { mode: 'proxy', url: 'http://127.0.0.1:61002' }
      }
    })
    expect(await network.resolveRouteForSource('claude', 'https://open.bigmodel.cn/api')).toEqual({
      kind: 'proxy',
      endpoint: 'http://127.0.0.1:61002'
    })
    expect(await network.resolveRouteForSource('executor', 'https://api.anthropic.com/v1')).toEqual(
      {
        kind: 'proxy',
        endpoint: 'http://127.0.0.1:61001'
      }
    )
  } finally {
    await network.close()
    await rm(directory, { recursive: true, force: true })
  }
})

test('main-process global fetch capture routes authenticated non-loopback HTTP through the app endpoint', async () => {
  if (process.versions.bun) {
    // Vitest's Bun runtime does not implement Node's global proxy dispatcher.
    return
  }
  const setter = (
    nodeHttp as unknown as {
      setGlobalProxyFromEnv?: (env: Record<string, string>) => () => void
    }
  ).setGlobalProxyFromEnv
  if (typeof setter !== 'function') {
    return
  }
  const directory = await mkdtemp(join(tmpdir(), 'tavro-network-capture-fetch-'))
  const server = nodeHttp.createServer((_request, response) => {
    // End the CONNECT tunnel as well as the response when Node reuses fetch sockets.
    response.setHeader('Connection', 'close')
    response.end('main-fetch-ok')
  })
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
      server.listen(0, '127.0.0.1', () => {
        const address = server.address()
        resolve(typeof address === 'object' && address ? address.port : 0)
      })
    })
    const proxyUrl = network.channelProxyUrl('app')!
    restore = setter({
      HTTP_PROXY: proxyUrl,
      HTTPS_PROXY: proxyUrl,
      http_proxy: proxyUrl,
      https_proxy: proxyUrl,
      NO_PROXY: '',
      no_proxy: ''
    })
    const response = await fetch(`http://127.0.0.1:${port}/main-process`)
    expect(await response.text()).toBe('main-fetch-ok')
    await expect
      .poll(() =>
        network
          .snapshot()
          .entries.find((item) => item.host === '127.0.0.1' && item.port === String(port))
      )
      .toMatchObject({ source: 'app', route: 'direct', state: 'completed' })
  } finally {
    restore?.()
    await network.close()
    await new Promise<void>((resolve) => server.close(() => resolve()))
    await rm(directory, { recursive: true, force: true })
  }
})

test('capture upstream policies expose configured proxy and unsupported system policy', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'tavro-network-policies-'))
  const configured = new NetworkService(join(directory, 'configured.json'), {
    proxySettings: () => ({
      httpProxyUrl: 'http://proxy.example:3128',
      httpProxyBypassRules: ''
    }),
    env: {},
    systemProxy: async () => ({ kind: 'none' }),
    attributeOwners: false
  })
  const pac = new NetworkService(join(directory, 'pac.json'), {
    proxySettings: () => null,
    env: {},
    systemProxy: async () => ({ kind: 'unsupported', reason: 'pac' }),
    attributeOwners: false
  })
  try {
    await configured.start()
    expect(await configured.captureRoutingSupported()).toBe(true)
    expect(await configured.captureUpstreamPolicies()).toEqual({
      http: { kind: 'http', proxyUrl: 'http://proxy.example:3128', bypassRules: '' },
      https: { kind: 'http', proxyUrl: 'http://proxy.example:3128', bypassRules: '' }
    })
    await pac.start()
    expect(await pac.captureRoutingSupported()).toBe(false)
    expect(await pac.captureUpstreamPolicies()).toEqual({
      http: { kind: 'unsupported', reason: 'system-proxy-pac' },
      https: { kind: 'unsupported', reason: 'system-proxy-pac' }
    })
  } finally {
    await configured.close()
    await pac.close()
    await rm(directory, { recursive: true, force: true })
  }
})
