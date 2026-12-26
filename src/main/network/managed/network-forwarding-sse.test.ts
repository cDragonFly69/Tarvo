import { createServer, request as httpRequest } from 'node:http'
import { connect } from 'node:net'
import { expect, it } from 'vitest'
import { forwardManagedHttp } from './network-forwarding'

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
