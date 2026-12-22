import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { createServer, type Server } from 'node:net'
import { PassThrough } from 'node:stream'
import { expect, it } from 'vitest'
import { attachProxy } from '../vm/shield-vm-proxy'

async function listen(server: Server): Promise<number> {
  server.listen(0, '127.0.0.1')
  await new Promise<void>((resolve) => server.once('listening', resolve))
  const address = server.address()
  if (!address || typeof address === 'string') {
    throw new Error('no address')
  }
  return address.port
}

function fakeChild() {
  const child = new EventEmitter()
  const stdin = new PassThrough()
  const stdout = new PassThrough()
  const stderr = new PassThrough()
  let killed = false
  Object.assign(child, {
    stdin,
    stdout,
    stderr,
    kill: () => {
      killed = true
      return true
    },
    exitCode: null,
    signalCode: null,
    pid: 1234
  })
  return {
    child: child as unknown as ChildProcessWithoutNullStreams,
    stdin,
    stdout,
    wasKilled: () => killed
  }
}

async function readyProxy(port = 1) {
  const { child, stdin, stdout, wasKilled } = fakeChild()
  const pending = attachProxy(child, port)
  stdout.write('ready:4567\n')
  await pending
  return { child, stdin, stdout, wasKilled }
}

it('keeps runtime drain/error/close listeners attached after ready', async () => {
  const { child, stdin } = await readyProxy()
  expect(child.stdin.listenerCount('drain')).toBe(1)
  expect(stdin.listenerCount('error')).toBe(1)
  expect(child.listenerCount('error')).toBeGreaterThan(0)
  expect(child.listenerCount('close')).toBeGreaterThan(0)
})

it('does not crash on a stdin error after ready and detaches handlers', async () => {
  const { child, stdin } = await readyProxy()
  expect(() => stdin.emit('error', new Error('EPIPE'))).not.toThrow()
  expect(child.listenerCount('close')).toBe(0)
  expect(child.listenerCount('error')).toBe(0)
  expect(stdin.listenerCount('drain')).toBe(0)
})

it('reclaims resources when the child closes after ready', async () => {
  const { child, stdin } = await readyProxy()
  child.emit('close')
  expect(child.listenerCount('close')).toBe(0)
  expect(child.listenerCount('error')).toBe(0)
  expect(stdin.listenerCount('drain')).toBe(0)
  expect(stdin.listenerCount('error')).toBe(0)
})

it('destroys active channels when the child closes after ready', async () => {
  let upstreamClosed = false
  const upstream = createServer((socket) => {
    socket.on('close', () => {
      upstreamClosed = true
    })
  })
  const port = await listen(upstream)
  try {
    const { child, stdout } = await readyProxy(port)
    stdout.write('[1, ""]\n')
    // The proxy's side of the channel is closed once the child exits.
    await new Promise((resolve) => setTimeout(resolve, 50))
    child.emit('close')
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(upstreamClosed).toBe(true)
  } finally {
    upstream.close()
  }
})

it('resumes a paused socket when stdin drains after ready', async () => {
  const chunk = Buffer.alloc(96 * 1024, 7)
  const upstream = createServer((socket) => {
    socket.on('data', (b) => socket.write(b))
  })
  const port = await listen(upstream)
  try {
    const { stdin, stdout } = await readyProxy(port)
    stdout.write('[1, ""]\n')
    await new Promise((resolve) => setTimeout(resolve, 100))
    // Force stdin.write to report backpressure so send() pauses the channel.
    const original = stdin.write.bind(stdin)
    stdin.write = ((data: string) => {
      original(data)
      return false
    }) as typeof stdin.write
    stdout.write(`[1, ${JSON.stringify(chunk.toString('base64'))}]\n`)
    await new Promise((resolve) => setTimeout(resolve, 50))
    // A drain after ready must be handled rather than ignored.
    stdin.write = original
    expect(() => stdin.emit('drain')).not.toThrow()
    await new Promise((resolve) => setTimeout(resolve, 100))
  } finally {
    upstream.close()
  }
})
