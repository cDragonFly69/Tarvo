import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { connect, createServer } from 'node:net'
import { afterEach, expect, it } from 'vitest'
import {
  endpointAuthorization,
  hostBridgeForwarder,
  injectConnectHead,
  startHostForwarder,
  withAuthorizedBridge
} from '../vm/shield-vm-bridge-proxy'

const children: ReturnType<typeof spawn>[] = []

afterEach(() => {
  for (const child of children.splice(0)) {
    child.kill()
  }
})

async function listen(server: ReturnType<typeof createServer>): Promise<number> {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') {
    throw new Error('no address')
  }
  return address.port
}

it('injects Basic on CONNECT and keeps bytes that follow the head in the same packet', async () => {
  const received: Buffer[] = []
  const listener = createServer((socket) => {
    socket.on('data', (chunk) => received.push(chunk))
  })
  const port = await listen(listener)
  const endpoint = `http://tavro-executor:secret@127.0.0.1:${port}`
  try {
    await withAuthorizedBridge(endpoint, async (bridgePort) => {
      const client = connect(bridgePort, '127.0.0.1')
      client.on('error', () => {})
      client.write(
        Buffer.concat([
          Buffer.from(
            'CONNECT api.anthropic.com:443 HTTP/1.1\r\nHost: api.anthropic.com\r\nProxy-Authorization: Basic wrong\r\n\r\n'
          ),
          Buffer.from('payload-after-head')
        ])
      )
      await new Promise((resolve) => setTimeout(resolve, 250))
      client.destroy()
    })
    await new Promise((resolve) => setTimeout(resolve, 100))
    const all = Buffer.concat(received).toString('utf8')
    expect(all).toContain(`Proxy-Authorization: ${endpointAuthorization(endpoint)}`)
    expect(all).not.toContain('Basic wrong')
    expect(all).toContain('payload-after-head')
  } finally {
    listener.close()
  }
})

it('tears down a channel when the client aborts or the upstream listener is gone', async () => {
  const listener = createServer((socket) => {
    socket.on('error', () => {})
    socket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
  })
  const port = await listen(listener)
  const forwarder = await startHostForwarder(port, 'Basic x', 200)
  const client = connect(forwarder.port, '127.0.0.1')
  client.on('error', () => {})
  client.write('CONNECT api.anthropic.com:443 HTTP/1.1\r\n\r\n')
  await once(client, 'data')
  client.destroy()
  await once(client, 'close')
  await new Promise((resolve) => setTimeout(resolve, 400))
  expect(forwarder.channels.size).toBe(0)
  await forwarder.close()
  listener.close()

  // Dead listener: relay fails closed without throwing or leaking.
  listener.close()
  await withAuthorizedBridge('http://u:p@127.0.0.1:1', async (bridgePort) => {
    const dead = connect(bridgePort, '127.0.0.1')
    dead.on('error', () => {})
    dead.write('CONNECT api.anthropic.com:443 HTTP/1.1\r\n\r\n')
    await once(dead, 'close')
  })
})

it('normalizes a split CONNECT head and rejects non-CONNECT or incomplete heads', () => {
  const auth = 'Basic abc'
  const split = Buffer.from('CONNECT api.anthropic.com:443 HTTP/1.1\r\nHost: x\r\n\r\nrest')
  const parsed = injectConnectHead(split, auth)
  expect(parsed?.head.toString()).toBe(
    `CONNECT api.anthropic.com:443 HTTP/1.1\r\nHost: x\r\nProxy-Authorization: ${auth}\r\n\r\n`
  )
  expect(parsed?.rest.toString()).toBe('rest')
  expect(injectConnectHead(Buffer.from('GET / HTTP/1.1\r\n\r\n'), auth)).toBeNull()
  expect(injectConnectHead(Buffer.from('CONNECT api.anthropic.com:443'), auth)).toBeNull()
})

it('host forwarder process injects the credential and never carries it in argv or output', async () => {
  const received: Buffer[] = []
  const listener = createServer((socket) => {
    socket.on('data', (chunk) => received.push(chunk))
  })
  const port = await listen(listener)
  const auth = endpointAuthorization(`http://tavro-executor:secret@127.0.0.1:${port}`)
  const child = spawn('node', ['-e', hostBridgeForwarder], {
    env: {
      PATH: process.env.PATH ?? '',
      TAVRO_SHIELD_BRIDGE_AUTH: auth,
      TAVRO_SHIELD_BRIDGE_PORT: String(port)
    }
  })
  children.push(child)
  expect(child.spawnargs.join(' ')).not.toContain('secret')
  expect(child.spawnargs.join(' ')).not.toContain(auth)
  let output = ''
  child.stdout.on('data', (chunk) => {
    output += chunk.toString('latin1')
  })
  await once(child.stdout, 'data')
  const match = /^ready:(\d+)\n/.exec(output)
  expect(match).not.toBeNull()
  const client = connect(Number(match![1]), '127.0.0.1')
  client.on('error', () => {})
  client.write('CONNECT api.anthropic.com:443 HTTP/1.1\r\nHost: api.anthropic.com\r\n\r\n')
  await new Promise((resolve) => setTimeout(resolve, 200))
  client.destroy()
  expect(Buffer.concat(received).toString('utf8')).toContain(`Proxy-Authorization: ${auth}`)
  expect(output).not.toContain(auth)
  expect(output).not.toContain('secret')
  listener.close()
})

it('host forwarder process exits cleanly when stdin reaches EOF', async () => {
  const listener = createServer(() => {})
  const port = await listen(listener)
  const auth = endpointAuthorization(`http://tavro-executor:secret@127.0.0.1:${port}`)
  const child = spawn('node', ['-e', hostBridgeForwarder], {
    env: {
      PATH: process.env.PATH ?? '',
      TAVRO_SHIELD_BRIDGE_AUTH: auth,
      TAVRO_SHIELD_BRIDGE_PORT: String(port)
    }
  })
  children.push(child)
  let output = ''
  child.stdout.on('data', (chunk) => {
    output += chunk.toString('latin1')
  })
  await once(child.stdout, 'data')
  expect(/^ready:(\d+)\n/.exec(output)).not.toBeNull()
  const startedAt = Date.now()
  child.stdin.end()
  const [code] = await once(child, 'close')
  expect(code).toBe(0)
  expect(Date.now() - startedAt).toBeLessThan(1500)
  listener.close()
})
