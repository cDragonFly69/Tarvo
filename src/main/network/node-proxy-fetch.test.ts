import { createServer, type Server } from 'node:http'
import {
  connect as netConnect,
  createServer as createTcpServer,
  type Server as TcpServer,
  type Socket
} from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { nodeProxyFetch } from './node-proxy-fetch'

type SocksTarget = { host: string; port: number }

function listen(server: Server | TcpServer): Promise<number> {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      if (!address || typeof address === 'string') {
        throw new Error('Server did not bind to a TCP port.')
      }
      resolve(address.port)
    })
  })
}

function closeServer(server: Server | TcpServer): Promise<void> {
  if ('closeAllConnections' in server) {
    server.closeAllConnections()
  }
  return new Promise((resolve) => server.close(() => resolve()))
}

function createSocks5Server(options: {
  username?: string
  password?: string
  onTarget?: (target: SocksTarget) => void
}): TcpServer {
  return createTcpServer((socket: Socket) => {
    let buffer: Buffer = Buffer.alloc(0)
    let stage: 'greeting' | 'auth' | 'connect' = 'greeting'
    const pump = (): void => {
      if (stage === 'greeting') {
        if (buffer.length < 2) {
          return
        }
        const methodCount = buffer[1]!
        if (buffer.length < 2 + methodCount) {
          return
        }
        const methods = [...buffer.subarray(2, 2 + methodCount)]
        buffer = buffer.subarray(2 + methodCount)
        const choose = options.username !== undefined && methods.includes(0x02) ? 0x02 : 0x00
        socket.write(Buffer.from([5, choose]))
        stage = choose === 0x02 ? 'auth' : 'connect'
        pump()
        return
      }
      if (stage === 'auth') {
        if (buffer.length < 2) {
          return
        }
        const usernameLength = buffer[1]!
        if (buffer.length < 3 + usernameLength) {
          return
        }
        const passwordLength = buffer[2 + usernameLength]!
        if (buffer.length < 3 + usernameLength + passwordLength) {
          return
        }
        const username = buffer.subarray(2, 2 + usernameLength).toString('utf8')
        const password = buffer
          .subarray(3 + usernameLength, 3 + usernameLength + passwordLength)
          .toString('utf8')
        buffer = buffer.subarray(3 + usernameLength + passwordLength)
        const ok = username === options.username && password === options.password
        socket.write(Buffer.from([1, ok ? 0 : 1]))
        if (!ok) {
          socket.end()
          return
        }
        stage = 'connect'
        pump()
        return
      }
      if (buffer.length < 4) {
        return
      }
      const addressType = buffer[3]
      let headerLength: number
      let host: string
      if (addressType === 1) {
        headerLength = 10
        if (buffer.length < headerLength) {
          return
        }
        host = [...buffer.subarray(4, 8)].join('.')
      } else if (addressType === 3) {
        if (buffer.length < 5) {
          return
        }
        const length = buffer[4]!
        headerLength = 5 + length + 2
        if (buffer.length < headerLength) {
          return
        }
        host = buffer.subarray(5, 5 + length).toString('utf8')
      } else {
        socket.destroy()
        return
      }
      const port = buffer.readUInt16BE(headerLength - 2)
      const extra = buffer.subarray(headerLength)
      buffer = Buffer.alloc(0)
      options.onTarget?.({ host, port })
      const targetSocket = netConnect({ host, port })
      targetSocket.once('connect', () => {
        socket.write(Buffer.from([5, 0, 0, 1, 0, 0, 0, 0, 0, 0]))
        if (extra.length > 0) {
          targetSocket.write(extra)
        }
        socket.off('data', onData)
        socket.pipe(targetSocket)
        targetSocket.pipe(socket)
      })
      targetSocket.on('error', () => socket.destroy())
    }
    const onData = (chunk: Buffer): void => {
      buffer = buffer.length === 0 ? chunk : Buffer.concat([buffer, chunk])
      pump()
    }
    socket.on('data', onData)
    socket.on('error', () => undefined)
  })
}

let servers: (Server | TcpServer)[] = []
afterEach(async () => {
  for (const server of servers) {
    await closeServer(server)
  }
  servers = []
})

describe('nodeProxyFetch', () => {
  it('applies the proxy to every hop of a cross-domain redirect chain', async () => {
    const proxied: string[] = []
    const proxy = createServer((request, response) => {
      proxied.push(request.url ?? '')
      if (request.url?.includes('/start')) {
        response.writeHead(302, { location: 'http://cdn.antigravity.test/archive.tar.gz' })
        response.end()
        return
      }
      response.writeHead(200, { 'content-type': 'text/plain' })
      response.end('archive-through-proxy')
    })
    const proxyPort = await listen(proxy)
    servers = [proxy]
    const proxyUrl = `http://127.0.0.1:${proxyPort}`

    const response = await nodeProxyFetch('http://antigravity.test/start', undefined, {
      HTTP_PROXY: proxyUrl,
      http_proxy: proxyUrl
    })

    expect(await response.text()).toBe('archive-through-proxy')
    expect(proxied).toEqual([
      'http://antigravity.test/start',
      'http://cdn.antigravity.test/archive.tar.gz'
    ])
  })

  it('tunnels HTTP requests through an authenticated SOCKS5 proxy', async () => {
    const origin = createServer((_request, response) => {
      response.writeHead(200, { 'content-type': 'text/plain' })
      response.end('origin-via-socks')
    })
    const originPort = await listen(origin)
    const targets: SocksTarget[] = []
    const socks = createSocks5Server({
      username: 'tavro',
      password: 'p@ss',
      onTarget: (target) => targets.push(target)
    })
    const socksPort = await listen(socks)
    servers = [origin, socks]
    const proxyUrl = `socks5://tavro:p%40ss@127.0.0.1:${socksPort}`

    const response = await nodeProxyFetch(
      `http://127.0.0.1:${originPort}/archive.tar.gz`,
      undefined,
      { HTTP_PROXY: proxyUrl, http_proxy: proxyUrl }
    )

    expect(await response.text()).toBe('origin-via-socks')
    expect(targets).toEqual([{ host: '127.0.0.1', port: originPort }])
  })

  it('honors NO_PROXY for SOCKS5 routes', async () => {
    const origin = createServer((_request, response) => {
      response.writeHead(200, { 'content-type': 'text/plain' })
      response.end('direct-origin')
    })
    const originPort = await listen(origin)
    servers = [origin]
    const response = await nodeProxyFetch(`http://127.0.0.1:${originPort}/direct`, undefined, {
      HTTP_PROXY: 'socks5://127.0.0.1:9',
      http_proxy: 'socks5://127.0.0.1:9',
      NO_PROXY: 'localhost,127.0.0.1',
      no_proxy: 'localhost,127.0.0.1'
    })

    expect(await response.text()).toBe('direct-origin')
  })

  it('rejects promptly when a SOCKS5 proxy never answers the handshake', async () => {
    const silent = createTcpServer(() => undefined)
    const silentPort = await listen(silent)
    servers = [silent]
    const controller = new AbortController()
    const pending = nodeProxyFetch(
      'http://antigravity.test/archive.tar.gz',
      { signal: controller.signal },
      {
        HTTP_PROXY: `socks5://127.0.0.1:${silentPort}`,
        http_proxy: `socks5://127.0.0.1:${silentPort}`
      }
    )
    controller.abort()

    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  })
})
