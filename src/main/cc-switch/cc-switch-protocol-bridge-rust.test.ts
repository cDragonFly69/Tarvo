import { once } from 'node:events'
import { createServer } from 'node:http'
import { afterEach, expect, it } from 'vitest'
import { CcSwitchProtocolBridge } from './cc-switch-protocol-bridge'
import type { ResolvedCcSwitchProvider } from './cc-switch-provider'

const servers: ReturnType<typeof createServer>[] = []
const bridges: CcSwitchProtocolBridge[] = []
afterEach(async () => {
  for (const bridge of bridges.splice(0)) {
    await bridge.close()
  }
  for (const server of servers.splice(0)) {
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
})

async function listen(server: ReturnType<typeof createServer>): Promise<string> {
  servers.push(server)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') {
    throw new Error('Missing fixture address')
  }
  return `http://127.0.0.1:${address.port}`
}

function codexProvider(baseURL: string): ResolvedCcSwitchProvider {
  return {
    authentication: 'api',
    app: 'codex',
    providerId: 'rust-bridge-fixture',
    name: 'Rust bridge fixture',
    baseURL,
    model: 'gpt-6.3-astra',
    protocol: 'responses',
    key: 'rust-bridge-secret-key',
    bearer: true,
    identity: '1'.repeat(64),
    endpointIdentity: '2'.repeat(64),
    reasoningLevels: []
  }
}

async function startBridge(baseURL: string) {
  const bridge = new CcSwitchProtocolBridge()
  bridges.push(bridge)
  await bridge.start()
  return bridge.register(codexProvider(baseURL))
}

it('streams chunked SSE through the real tavro-rust binary without waiting for the full response', async () => {
  const releaseSecond = Promise.withResolvers<void>()
  const upstream = await listen(
    createServer((_request, response) => {
      response.writeHead(200, { 'content-type': 'text/event-stream' })
      response.flushHeaders()
      response.write('data: {"type":"response.output_text.delta","delta":"first"}\n\n')
      void releaseSecond.promise.then(() => {
        response.write('data: {"type":"response.output_text.delta","delta":"second"}\n\n')
        response.end('data: {"type":"response.completed"}\n\n')
      })
    })
  )
  const endpoint = await startBridge(upstream)
  const response = await fetch(`${endpoint.baseURL}/responses`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${endpoint.key}`,
      'content-type': 'application/json',
      accept: 'text/event-stream'
    },
    body: JSON.stringify({ model: 'gpt-6.3-astra', input: 'stream' })
  })
  expect(response.status).toBe(200)
  const reader = response.body!.getReader()
  try {
    const first = await Promise.race([
      reader.read(),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('first SSE chunk was buffered')), 3000)
      )
    ])
    expect(first.done).toBe(false)
    if (first.done) {
      throw new Error('first SSE chunk was missing')
    }
    expect(Buffer.from(first.value).toString('utf8')).toContain('"delta":"first"')
    releaseSecond.resolve()
    let rest = ''
    for (;;) {
      const next = await reader.read()
      if (next.done) {
        break
      }
      rest += Buffer.from(next.value).toString('utf8')
    }
    expect(rest).toContain('"delta":"second"')
    expect(rest).toContain('response.completed')
  } finally {
    releaseSecond.resolve()
    await reader.cancel().catch(() => undefined)
  }
})

it('short-circuits repeated Codex 403 refusals through the real tavro-rust binary', async () => {
  let upstreamHits = 0
  const upstream = await listen(
    createServer(async (request, response) => {
      upstreamHits++
      for await (const _chunk of request) {
        // drain
      }
      response.writeHead(403, { 'content-type': 'application/json' })
      response.end(
        '{"error":{"message":"This account only allows Codex official clients"}}' +
          'event: response.failed\ndata: {"type":"response.failed"}\n\n'
      )
    })
  )
  const endpoint = await startBridge(upstream)
  const send = (turnId: string) =>
    fetch(`${endpoint.baseURL}/responses`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${endpoint.key}`,
        'content-type': 'application/json',
        'x-codex-turn-metadata': JSON.stringify({ thread_id: 'thread-rust', turn_id: turnId })
      },
      body: JSON.stringify({ model: 'gpt-6.3-astra', input: 'hi' })
    })
  const first = await send('turn-1')
  expect(first.status).toBe(403)
  const firstText = await first.text()
  expect(firstText).toContain('This account only allows Codex official clients')
  expect(firstText).not.toContain('response.failed')
  const retry = await send('turn-1')
  expect(retry.status).toBe(403)
  await retry.text()
  expect(upstreamHits).toBe(1)
  const nextTurn = await send('turn-2')
  expect(nextTurn.status).toBe(403)
  await nextTurn.text()
  expect(upstreamHits).toBe(2)
})

it('fails explicitly when the tavro-rust bridge binary is missing without Node fallback', async () => {
  const bridge = new CcSwitchProtocolBridge(undefined, undefined, {
    executable: '/nonexistent/tavro-rust-models-bridge'
  })
  bridges.push(bridge)
  await expect(bridge.start()).rejects.toThrow(
    /tavro-rust models-ccswitch-bridge binary was not found/
  )
})
