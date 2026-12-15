import { createServer, type IncomingMessage, type Server } from 'node:http'
import { readdir, readFile } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { afterEach, expect, test, vi } from 'vitest'
import type { Session } from 'electron'

const mockState = vi.hoisted(() => ({
  defaultSession: undefined as Session | undefined,
  fetchCalls: 0,
  requestCalls: 0
}))

vi.mock('electron', async () => {
  const { EventEmitter } = await import('node:events')
  const { PassThrough } = await import('node:stream')
  const http = await import('node:http')
  class FakeRequest extends EventEmitter {
    private readonly headers: Record<string, string> = {}
    constructor(private readonly options: Electron.ClientRequestConstructorOptions | string) {
      super()
    }
    setHeader(name: string, value: string): void {
      this.headers[name] = value
    }
    abort(): void {}
    end(): void {
      const rawUrl = typeof this.options === 'string' ? this.options : (this.options.url ?? '')
      const url = new URL(rawUrl)
      const method = typeof this.options === 'string' ? 'GET' : (this.options.method ?? 'GET')
      const reject = (): void => {
        const response = Object.assign(new PassThrough(), {
          statusCode: 407,
          statusMessage: 'Proxy Authentication Required',
          headers: {} as Record<string, string>
        })
        response.end()
        this.emit('response', response)
      }
      const send = (authorization?: string): void => {
        const req = http.request(
          {
            hostname: url.hostname,
            port: url.port,
            path: `${url.pathname}${url.search}`,
            method,
            headers: {
              connection: 'close',
              ...this.headers,
              ...(authorization ? { 'proxy-authorization': authorization } : {})
            }
          },
          (response: IncomingMessage) => {
            if (response.statusCode === 407 && !authorization) {
              response.resume()
              let settled = false
              if (this.listenerCount('login') === 0) {
                reject()
                return
              }
              this.emit(
                'login',
                {
                  isProxy: true,
                  host: url.hostname,
                  port: Number(url.port),
                  scheme: 'basic',
                  realm: 'Tavro Network Capture'
                },
                (username?: string, password?: string) => {
                  if (settled) {
                    return
                  }
                  settled = true
                  if (!username || !password) {
                    reject()
                    return
                  }
                  send(`Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`)
                }
              )
              return
            }
            this.emit('response', response)
          }
        )
        req.on('error', (error) => this.emit('error', error))
        req.end()
      }
      send()
    }
  }
  return {
    net: {
      fetch: vi.fn(async () => {
        mockState.fetchCalls += 1
        return new Response('proxy required', { status: 407 })
      }),
      request: vi.fn((options: Electron.ClientRequestConstructorOptions | string) => {
        mockState.requestCalls += 1
        return new FakeRequest(options)
      })
    },
    session: {
      get defaultSession() {
        return mockState.defaultSession
      }
    }
  }
})

import { setElectronProxyCredentialsForSession } from '../network/electron-proxy-credentials'
import { fetchWithElectronManualRedirects } from './electron-manual-redirect-fetch'
import { createProxyLoginRequest, fetchWithSessionProxyLogin } from './electron-proxy-login-fetch'

async function listen(server: Server): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      if (!address || typeof address === 'string') {
        reject(new Error('Test server did not bind.'))
        return
      }
      resolve(address.port)
    })
  })
}

function closeServer(server: Server): Promise<void> {
  return new Promise((resolve) => {
    server.close(() => resolve())
    server.closeAllConnections()
  })
}

function challengeProxy(expectedAuthorization: string): {
  server: Server
  hits: () => number
} {
  let hits = 0
  const server = createServer((request, response) => {
    hits += 1
    if (request.headers['proxy-authorization'] === expectedAuthorization) {
      response.writeHead(200, { 'content-type': 'text/plain' })
      response.end('proxy-ok')
      return
    }
    response.writeHead(407, { 'proxy-authenticate': 'Basic realm="Tavro Network Capture"' })
    response.end()
  })
  return { server, hits: () => hits }
}

function configureDefaultSession(port: number): Session {
  const session = {} as Session
  mockState.defaultSession = session
  setElectronProxyCredentialsForSession(session, {
    host: '127.0.0.1',
    port,
    username: 'tavro-app',
    password: 'local-secret'
  })
  return session
}

afterEach(() => {
  mockState.defaultSession = undefined
  mockState.fetchCalls = 0
  mockState.requestCalls = 0
})

test('cold default-session fetch answers a local 407 challenge through the login listener', async () => {
  const expectedAuthorization = `Basic ${Buffer.from('tavro-app:local-secret').toString('base64')}`
  const proxy = challengeProxy(expectedAuthorization)
  try {
    const port = await listen(proxy.server)
    configureDefaultSession(port)
    const response = await fetchWithSessionProxyLogin(`http://127.0.0.1:${port}/resource`)
    expect(response.status).toBe(200)
    expect(await response.text()).toBe('proxy-ok')
    expect(mockState.fetchCalls).toBe(0)
    expect(proxy.hits()).toBe(2)

    const redirectResponse = await fetchWithElectronManualRedirects(
      `http://127.0.0.1:${port}/resource`
    )
    expect(redirectResponse.status).toBe(200)
    expect(await redirectResponse.text()).toBe('proxy-ok')
  } finally {
    await closeServer(proxy.server)
  }
})

test('proxy-login request wrapper answers a 407 challenge and unconfigured sessions fall back', async () => {
  const expectedAuthorization = `Basic ${Buffer.from('tavro-app:local-secret').toString('base64')}`
  const proxy = challengeProxy(expectedAuthorization)
  try {
    const port = await listen(proxy.server)
    configureDefaultSession(port)
    const request = createProxyLoginRequest({
      method: 'GET',
      url: `http://127.0.0.1:${port}/resource`
    })
    const status = await new Promise<number | undefined>((resolve, reject) => {
      request.on('response', (response) => {
        resolve(response.statusCode)
      })
      request.on('error', reject)
      request.end()
    })
    expect(status).toBe(200)
    expect(mockState.fetchCalls).toBe(0)

    mockState.defaultSession = {} as Session
    const unconfigured = await fetchWithSessionProxyLogin('https://example.invalid/')
    expect(unconfigured.status).toBe(407)
    expect(mockState.fetchCalls).toBe(1)
  } finally {
    await closeServer(proxy.server)
  }
})

test('all main-process Electron net.fetch/net.request calls use the proxy-login wrapper', async () => {
  const root = process.cwd()
  const allowed = new Set(['src/main/host/electron-proxy-login-fetch.ts'])
  const expectedWrapperUsers = [
    'src/main/host/electron-manual-redirect-fetch.ts',
    'src/main/host/electron-http-client.ts',
    'src/main/host/electron-speech-services.ts',
    'src/main/updater/releases/updater-changelog.ts',
    'src/main/updater/releases/updater-release-readiness.ts',
    'src/main/updater/releases/updater-prerelease-feed.ts',
    'src/main/updater/releases/updater-release-builds.ts',
    'src/main/updater/nudges/nudge-campaign.ts',
    'src/main/browser/extensions/web-store/browser-extension-webstore-updater.ts',
    'src/main/ipc/feedback/feedback-request.ts'
  ]
  const offenders: string[] = []
  async function visit(directory: string): Promise<void> {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name)
      if (entry.isDirectory()) {
        await visit(path)
        continue
      }
      if (!/\.(?:ts|tsx)$/.test(entry.name) || /\.test\./.test(entry.name)) {
        continue
      }
      const source = await readFile(path, 'utf8')
      if (/\bnet\.(?:fetch|request)\s*\(/.test(source)) {
        const name = relative(root, path).replaceAll('\\', '/')
        if (!allowed.has(name)) {
          offenders.push(name)
        }
      }
    }
  }
  await visit(join(root, 'src'))
  expect(offenders).toEqual([])
  for (const path of expectedWrapperUsers) {
    expect(await readFile(join(root, path), 'utf8')).toContain('electron-proxy-login-fetch')
  }
})
