import { createServer, request as httpRequest } from 'node:http'
import { connect } from 'node:net'
import { expect, it } from 'vitest'
import { forwardManagedHttp } from './network-forwarding'
import { ManagedHttpKeepAlivePool } from './network-http-keepalive-pool'

it('flushes SSE response headers immediately before the first body chunk arrives', async () => {
  let releaseChunk!: () => void
  const chunkReady = new Promise<void>((resolve) => {
    releaseChunk = resolve
  })

  const upstream = createServer((_req, res) => {
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache'
    })
    res.flushHeaders()
    void chunkReady.then(() => {
      res.write('data: {"delta":"Hi"}\n\n')
      res.end()
    })
  })
  await new Promise<void>((resolve) => upstream.listen(0, '127.0.0.1', resolve))
  const upstreamPort = (upstream.address() as { port: number }).port

  const proxy = createServer((req, res) => {
    void forwardManagedHttp(
      {
        begin: (_channel, host, port, protocol, client) => ({
          entry: {
            id: 'sse-1',
            source: 'executor',
            host,
            port: String(port),
            protocol,
            route: 'direct',
            state: 'open',
            startedAt: Date.now(),
            bytesSent: 0,
            bytesReceived: 0
          },
          client,
          abort: new AbortController()
        }),
        connect: async (connection) =>
          await new Promise((resolveSocket, rejectSocket) => {
            const socket = connect(Number(connection.entry.port), connection.entry.host)
            socket.once('connect', () => resolveSocket(socket))
            socket.once('error', rejectSocket)
          }),
        finish: () => {}
      },
      { key: 'executor', source: 'executor' },
      req,
      res
    )
  })
  await new Promise<void>((resolve) => proxy.listen(0, '127.0.0.1', resolve))
  const proxyPort = (proxy.address() as { port: number }).port

  try {
    const result = await new Promise<{
      xAccelBuffering: string | undefined
      body: string
    }>((resolveResult, rejectResult) => {
      const req = httpRequest(
        {
          host: '127.0.0.1',
          port: proxyPort,
          method: 'GET',
          path: `http://127.0.0.1:${upstreamPort}/events`
        },
        (res) => {
          // Headers MUST arrive before we release the first body chunk.
          const xAccelBuffering = res.headers['x-accel-buffering'] as string | undefined
          releaseChunk()
          let body = ''
          res.setEncoding('utf8')
          res.on('data', (chunk) => {
            body += chunk
          })
          res.on('end', () => resolveResult({ xAccelBuffering, body }))
        }
      )
      req.on('error', rejectResult)
      req.end()
    })

    expect(result.xAccelBuffering).toBe('no')
    expect(result.body).toBe('data: {"delta":"Hi"}\n\n')
  } finally {
    proxy.close()
    upstream.close()
  }
})

it('reuses upstream Keep-Alive sockets across sequential managed HTTP requests and clears on reset', async () => {
  const upstream = createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'text/plain', connection: 'keep-alive' })
    res.end('ok')
  })
  await new Promise<void>((resolve) => upstream.listen(0, '127.0.0.1', resolve))
  const upstreamPort = (upstream.address() as { port: number }).port

  const pool = new ManagedHttpKeepAlivePool()
  let dialCount = 0
  const proxy = createServer((req, res) => {
    void forwardManagedHttp(
      {
        httpKeepAlivePool: pool,
        begin: (_channel, host, port, protocol, client) => ({
          entry: {
            id: `ka-${dialCount}`,
            source: 'executor',
            host,
            port: String(port),
            protocol,
            route: 'direct',
            state: 'open',
            startedAt: Date.now(),
            bytesSent: 0,
            bytesReceived: 0
          },
          client,
          abort: new AbortController()
        }),
        connect: async (connection) => {
          dialCount += 1
          return await new Promise((resolveSocket, rejectSocket) => {
            const socket = connect(Number(connection.entry.port), connection.entry.host)
            socket.once('connect', () => resolveSocket(socket))
            socket.once('error', rejectSocket)
          })
        },
        finish: () => {}
      },
      { key: 'executor', source: 'executor' },
      req,
      res
    )
  })
  await new Promise<void>((resolve) => proxy.listen(0, '127.0.0.1', resolve))
  const proxyPort = (proxy.address() as { port: number }).port

  const sendOne = () =>
    new Promise<string>((resolveBody, rejectBody) => {
      const req = httpRequest(
        {
          host: '127.0.0.1',
          port: proxyPort,
          method: 'GET',
          path: `http://127.0.0.1:${upstreamPort}/ping`,
          headers: { connection: 'keep-alive' }
        },
        (res) => {
          let body = ''
          res.setEncoding('utf8')
          res.on('data', (chunk) => {
            body += chunk
          })
          res.on('end', () => resolveBody(body))
        }
      )
      req.on('error', rejectBody)
      req.end()
    })

  try {
    expect(await sendOne()).toBe('ok')
    expect(await sendOne()).toBe('ok')
    // Second request reused the pooled Keep-Alive socket without dialing again.
    expect(dialCount).toBe(1)
    expect(pool.size).toBe(1)

    pool.clear()
    expect(pool.size).toBe(0)
    expect(await sendOne()).toBe('ok')
    expect(dialCount).toBe(2)
  } finally {
    pool.clear()
    proxy.close()
    upstream.close()
  }
})
