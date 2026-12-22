import { once } from 'node:events'
import { createServer as createHttpServer } from 'node:http'
import { connect, createServer, type Socket } from 'node:net'
import { expect, it } from 'vitest'
import { withProbeProxyListener } from '../vm/shield-vm-egress-probe'

async function listen(server: ReturnType<typeof createServer>): Promise<number> {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') {
    throw new Error('no address')
  }
  return address.port
}

function endpointAuth(endpoint: string): string {
  const url = new URL(endpoint)
  return `Basic ${Buffer.from(
    `${decodeURIComponent(url.username)}:${decodeURIComponent(url.password)}`
  ).toString('base64')}`
}

/** True when nothing is listening on the loopback port anymore. */
function isClosed(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const probe = connect(port, '127.0.0.1')
    probe.on('error', () => resolve(true))
    probe.on('connect', () => {
      probe.destroy()
      resolve(false)
    })
  })
}

it('rejects unauthenticated CONNECT with 407 and closes the socket', async () => {
  const upstream = createServer((socket) => socket.destroy())
  const port = await listen(upstream)
  try {
    await withProbeProxyListener(`http://127.0.0.1:${port}`, async (endpoint) => {
      const url = new URL(endpoint)
      const socket: Socket = connect(Number(url.port), '127.0.0.1')
      socket.on('error', () => {})
      socket.write('CONNECT api.anthropic.com:443 HTTP/1.1\r\nHost: api.anthropic.com:443\r\n\r\n')
      const [data] = (await once(socket, 'data')) as [Buffer]
      expect(data.toString('latin1')).toContain('407 Proxy Authentication Required')
      await once(socket, 'close')
    })
  } finally {
    upstream.close()
  }
})

it('tunnels an authorized CONNECT with trailing bytes and releases everything on abort', async () => {
  // Minimal upstream HTTP proxy: accepts CONNECT and echoes tunnel bytes back.
  const upstream = createHttpServer()
  upstream.on('connect', (_request, socket) => {
    socket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
    socket.on('data', (chunk) => socket.write(chunk))
    socket.on('error', () => {})
  })
  await new Promise<void>((resolve) => upstream.listen(0, '127.0.0.1', () => resolve()))
  const address = upstream.address()
  const port = typeof address === 'object' && address ? address.port : 0
  try {
    let listenerPort = 0
    await withProbeProxyListener(`http://127.0.0.1:${port}`, async (endpoint) => {
      const url = new URL(endpoint)
      listenerPort = Number(url.port)
      const client = connect(listenerPort, '127.0.0.1')
      client.on('error', () => {})
      client.write(
        `CONNECT api.anthropic.com:443 HTTP/1.1\r\nHost: api.anthropic.com:443\r\nProxy-Authorization: ${endpointAuth(endpoint)}\r\n\r\nearly-bytes`
      )
      let seen = ''
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`no echo: ${seen}`)), 5000)
        client.on('data', (chunk) => {
          seen += chunk.toString('latin1')
          if (seen.includes('early-bytes')) {
            clearTimeout(timer)
            resolve()
          }
        })
      })
      expect(seen).toContain('200 Connection Established')
      expect(seen).toContain('early-bytes')
      client.destroy()
      await once(client, 'close')
    })
    // Listener is gone once the callback has settled.
    await expect(isClosed(listenerPort)).resolves.toBe(true)
  } finally {
    upstream.close()
  }
})

it('releases the listener even when the run callback throws', async () => {
  const upstream = createServer((socket) => socket.destroy())
  const port = await listen(upstream)
  let captured = ''
  try {
    await expect(
      withProbeProxyListener(`http://127.0.0.1:${port}`, async (endpoint) => {
        captured = endpoint
        throw new Error('probe failed')
      })
    ).rejects.toThrow('probe failed')
    await expect(isClosed(Number(new URL(captured).port))).resolves.toBe(true)
  } finally {
    upstream.close()
  }
})
