import { once } from 'node:events'
import { createServer, type IncomingHttpHeaders } from 'node:http'
import { afterEach, expect, it } from 'vitest'
import { CcSwitchProtocolBridge } from './cc-switch-protocol-bridge'
import type { ResolvedCcSwitchProvider } from './cc-switch-provider'
import type { MainHttpClient } from '../network/http-client'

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

const PROXY_ENV_KEYS = [
  'HTTP_PROXY',
  'http_proxy',
  'HTTPS_PROXY',
  'https_proxy',
  'ALL_PROXY',
  'all_proxy',
  'NO_PROXY',
  'no_proxy'
] as const

function snapshotProxyEnv(): Record<string, string | undefined> {
  return Object.fromEntries(PROXY_ENV_KEYS.map((key) => [key, process.env[key]]))
}

function restoreProxyEnv(snapshot: Record<string, string | undefined>): void {
  for (const key of PROXY_ENV_KEYS) {
    const value = snapshot[key]
    if (value === undefined) {
      delete process.env[key]
    } else {
      process.env[key] = value
    }
  }
}

async function withProxyEnv(
  values: Partial<Record<(typeof PROXY_ENV_KEYS)[number], string>>,
  run: () => Promise<void>
): Promise<void> {
  const snapshot = snapshotProxyEnv()
  try {
    for (const key of PROXY_ENV_KEYS) {
      delete process.env[key]
    }
    Object.assign(process.env, values)
    await run()
  } finally {
    restoreProxyEnv(snapshot)
  }
}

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

it('forwards native requests through a configured host proxy without bypassing proxy policy', async () => {
  await withProxyEnv({ HTTPS_PROXY: 'http://127.0.0.1:1' }, async () => {
    const seen = Promise.withResolvers<{
      url: string
      headers: IncomingHttpHeaders
      body: string
    }>()
    const proxy = await listen(
      createServer(async (request, response) => {
        let body = ''
        for await (const chunk of request) {
          body += chunk
        }
        seen.resolve({ url: request.url ?? '', headers: request.headers, body })
        response.writeHead(200, { 'content-type': 'text/event-stream' })
        response.end('data: {"type":"response.completed"}\n\n')
      })
    )
    process.env.HTTPS_PROXY = proxy
    const bridge = new CcSwitchProtocolBridge()
    bridges.push(bridge)
    await bridge.start()
    const endpoint = bridge.register(codexProvider('http://upstream.synthetic.invalid'))
    const rawBody = '{ "model": "gpt-6.3-astra", "input": "through-proxy", "stream": true }'
    const response = await fetch(`${endpoint.baseURL}/responses`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${endpoint.key}`,
        'content-type': 'application/json',
        'session-id': 'proxy-session',
        'x-client-request-id': 'proxy-request'
      },
      body: rawBody
    })
    expect(response.status).toBe(200)
    expect(await response.text()).toContain('response.completed')
    const captured = await seen.promise
    expect(captured.url).toBe('http://upstream.synthetic.invalid/v1/responses')
    expect(captured.headers.authorization).toBe('Bearer rust-bridge-secret-key')
    expect(captured.headers['session-id']).toBe('proxy-session')
    expect(captured.headers['x-client-request-id']).toBe('proxy-request')
    expect(captured.body).toBe(rawBody)
  })
})

it('delegates native requests to the protected host adapter when proxy bypass uses Electron-only rules', async () => {
  await withProxyEnv({ HTTPS_PROXY: 'http://127.0.0.1:1', NO_PROXY: '<-loopback>' }, async () => {
    const calls: { url: string; headers: Record<string, string>; body: string }[] = []
    const mockHttp: MainHttpClient = {
      proxySession: () => null,
      fetch: async (url, init) => {
        calls.push({
          url: String(url),
          headers: Object.fromEntries(new Headers(init?.headers).entries()),
          body: typeof init?.body === 'string' ? init.body : ''
        })
        return new Response('data: {"type":"response.completed"}\n\n', {
          status: 200,
          headers: { 'content-type': 'text/event-stream' }
        })
      }
    }
    const bridge = new CcSwitchProtocolBridge(() => mockHttp)
    bridges.push(bridge)
    await bridge.start()
    const endpoint = bridge.register(codexProvider('https://upstream.synthetic.invalid'))
    const rawBody = '{ "model": "gpt-6.3-astra", "input": "delegated", "stream": true }'
    const response = await fetch(`${endpoint.baseURL}/responses`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${endpoint.key}`,
        'content-type': 'application/json',
        accept: 'text/event-stream'
      },
      body: rawBody
    })
    expect(response.status).toBe(200)
    expect(await response.text()).toContain('response.completed')
    expect(calls).toHaveLength(1)
    expect(calls[0]!.url).toBe('https://upstream.synthetic.invalid/v1/responses')
    expect(calls[0]!.headers.authorization).toBe('Bearer rust-bridge-secret-key')
    expect(calls[0]!.body).toBe(rawBody)
  })
})

it('forwards Gemini GET without a request body and preserves the upstream status code', async () => {
  await withProxyEnv({ HTTPS_PROXY: 'http://127.0.0.1:1' }, async () => {
    let seenMethod = ''
    let seenBody = ''
    let seenContentLength: string | undefined
    const upstream = await listen(
      createServer(async (request, response) => {
        seenMethod = request.method ?? ''
        seenContentLength = request.headers['content-length']
        for await (const chunk of request) {
          seenBody += chunk
        }
        response.writeHead(201, { 'content-type': 'text/event-stream' })
        response.end(
          'data: {"candidates":[{"content":{"role":"model","parts":[{"text":"GEMINI_GET_OK"}]}}]}\n\n'
        )
      })
    )
    const bridge = new CcSwitchProtocolBridge()
    bridges.push(bridge)
    await bridge.start()
    const endpoint = bridge.register({
      authentication: 'api',
      app: 'antigravity',
      providerId: 'gemini-get-fixture',
      name: 'gemini-get-fixture',
      baseURL: upstream,
      model: 'gemini-4-neon',
      protocol: 'gemini',
      key: 'real-gemini-api-key',
      bearer: false,
      identity: '3'.repeat(64),
      endpointIdentity: '4'.repeat(64),
      reasoningLevels: []
    })
    const response = await fetch(
      `${endpoint.baseURL}/v1beta/models/gemini-4-neon:streamGenerateContent?alt=sse`,
      {
        method: 'GET',
        headers: { 'x-goog-api-key': endpoint.key }
      }
    )
    expect(response.status).toBe(201)
    expect(await response.text()).toContain('GEMINI_GET_OK')
    expect(seenMethod).toBe('GET')
    expect(seenBody).toBe('')
    expect(seenContentLength).toBeUndefined()
  })
})
