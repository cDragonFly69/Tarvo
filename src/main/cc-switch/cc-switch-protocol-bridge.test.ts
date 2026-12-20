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

async function route(baseURL: string) {
  const bridge = new CcSwitchProtocolBridge()
  bridges.push(bridge)
  await bridge.start()
  const provider: ResolvedCcSwitchProvider = {
    authentication: 'api',
    app: 'claude',
    providerId: 'fixture',
    name: 'Fixture',
    baseURL,
    model: 'test-model',
    protocol: 'anthropic',
    key: 'synthetic-source-secret',
    bearer: false,
    identity: 'fixture',
    endpointIdentity: 'fixture',
    reasoningLevels: []
  }
  return bridge.register(provider)
}

const body = JSON.stringify({
  model: 'test-model',
  messages: [{ role: 'user', content: 'fixture' }]
})

it('keeps provider credentials behind an authenticated loopback route and rejects browser origins and forged hosts', async () => {
  const seen: { key?: string; body: string }[] = []
  const base = await listen(
    createServer(async (request, response) => {
      let text = ''
      for await (const chunk of request) {
        text += chunk
      }
      seen.push({ key: request.headers['x-api-key']?.toString(), body: text })
      response.writeHead(400, { 'content-type': 'application/json' })
      response.end('upstream rejected synthetic-source-secret')
    })
  )
  const endpoint = await route(base)
  expect(endpoint.key).not.toBe('synthetic-source-secret')
  const url = `${endpoint.baseURL}/v1/messages`
  const rejectedHeaders: Record<string, string>[] = [
    {},
    { 'x-api-key': 'wrong' },
    { 'x-api-key': endpoint.key, origin: 'https://example.com' },
    { 'x-api-key': endpoint.key, host: 'example.com' }
  ]
  for (const headers of rejectedHeaders) {
    const response = await fetch(url, { method: 'POST', headers, body })
    expect(response.status).toBe(401)
    await response.text()
  }
  expect(seen).toEqual([])
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'x-api-key': endpoint.key },
    body
  })
  expect(response.status).toBe(400)
  const error = await response.text()
  expect(error).toContain('[redacted]')
  expect(error).not.toContain('synthetic-source-secret')
  expect(error).not.toContain(endpoint.key)
  expect(seen).toEqual([{ key: 'synthetic-source-secret', body }])
})

it('refuses credential redirects and aborts upstream when the native client disconnects', async () => {
  let redirected = false
  const target = await listen(
    createServer((_request, response) => {
      redirected = true
      response.end()
    })
  )
  const received = Promise.withResolvers<void>()
  const disconnected = Promise.withResolvers<void>()
  const upstream = await listen(
    createServer(async (request, response) => {
      let text = ''
      for await (const chunk of request) {
        text += chunk
      }
      if (JSON.parse(text).model === 'redirect') {
        response.writeHead(307, { location: `${target}/stolen` }).end()
        return
      }
      response.on('close', () => disconnected.resolve())
      response.writeHead(200, { 'content-type': 'text/event-stream' })
      response.write(': waiting\n\n')
      received.resolve()
    })
  )
  const endpoint = await route(upstream)
  const url = `${endpoint.baseURL}/v1/messages`
  const headers = { 'x-api-key': endpoint.key }
  const redirect = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify({ model: 'redirect' })
  })
  expect(redirect.status).toBe(502)
  await redirect.text()
  expect(redirected).toBe(false)
  const abort = new AbortController()
  const response = await fetch(url, { method: 'POST', headers, body, signal: abort.signal })
  await received.promise
  abort.abort()
  await response.body?.cancel().catch(() => undefined)
  await disconnected.promise
})

it('forwards native Gemini requests for Antigravity with custom headers and real API key', async () => {
  let receivedUrl = ''
  let receivedHeaders: Record<string, string | string[] | undefined> = {}
  let receivedBody = ''
  const upstream = await listen(
    createServer(async (request, response) => {
      receivedUrl = request.url ?? ''
      receivedHeaders = request.headers
      for await (const chunk of request) {
        receivedBody += chunk
      }
      response.writeHead(200, { 'content-type': 'text/event-stream' })
      response.end(
        'data: {"candidates":[{"content":{"role":"model","parts":[{"text":"ANTIGRAVITY_OK"}]}}]}\n\n'
      )
    })
  )
  const bridge = new CcSwitchProtocolBridge()
  bridges.push(bridge)
  await bridge.start()
  const endpoint = bridge.register({
    authentication: 'api',
    app: 'antigravity',
    providerId: 'ccs-gemini-fixture',
    name: 'gemini-4-neon',
    baseURL: upstream,
    model: 'gemini-4-neon',
    protocol: 'gemini',
    key: 'real-gemini-api-key',
    bearer: false,
    customHeaders: { originator: 'gemini_cli_test' },
    identity: 'a'.repeat(64),
    endpointIdentity: 'b'.repeat(64),
    reasoningLevels: ['low', 'high']
  })
  const payload = JSON.stringify({
    contents: [{ role: 'user', parts: [{ text: 'ping' }] }]
  })
  const unauth = await fetch(
    `${endpoint.baseURL}/v1beta/models/gemini-4-neon:streamGenerateContent?alt=sse`,
    {
      method: 'POST',
      headers: { 'x-goog-api-key': 'wrong-token', 'content-type': 'application/json' },
      body: payload
    }
  )
  expect(unauth.status).toBe(401)

  const ok = await fetch(
    `${endpoint.baseURL}/v1beta/models/gemini-4-neon:streamGenerateContent?alt=sse`,
    {
      method: 'POST',
      headers: {
        'x-goog-api-key': endpoint.key,
        'content-type': 'application/json',
        accept: 'text/event-stream'
      },
      body: payload
    }
  )
  expect(ok.status).toBe(200)
  expect(await ok.text()).toContain('ANTIGRAVITY_OK')
  expect(receivedUrl).toBe('/v1beta/models/gemini-4-neon:streamGenerateContent?alt=sse')
  expect(receivedHeaders['x-goog-api-key']).toBe('real-gemini-api-key')
  expect(receivedHeaders.originator).toBe('gemini_cli_test')
  expect(receivedBody).toBe(payload)
})

it('keeps an official-client restriction at 403 without echoing a second upstream frame', async () => {
  const baseURL = await listen(
    createServer((req, res) => {
      req.resume()
      res.writeHead(403, { 'content-type': 'application/json' })
      res.end(
        '{"error":{"message":"This account only allows Codex official clients"}}event: response.failed\ndata: {"error":"upstream_error"}'
      )
    })
  )
  const bridge = new CcSwitchProtocolBridge()
  bridges.push(bridge)
  await bridge.start()
  const endpoint = bridge.register({
    authentication: 'api',
    app: 'codex',
    providerId: 'fixture',
    name: 'Fixture',
    baseURL,
    model: 'test-model',
    protocol: 'responses',
    key: 'fixture-secret',
    bearer: true,
    identity: 'fixture',
    endpointIdentity: 'fixture',
    reasoningLevels: []
  })
  const response = await fetch(`${endpoint.baseURL}/responses`, {
    method: 'POST',
    headers: { authorization: `Bearer ${endpoint.key}` },
    body: JSON.stringify({ model: 'test-model', input: 'fixture' })
  })
  expect(response.status).toBe(403)
  const result = await response.text()
  expect(result).toContain('This account only allows Codex official clients')
  expect(result).not.toMatch(/response.failed|upstream_error|fixture-secret/)
})

it('preserves Codex official client headers on native responses passthrough', async () => {
  let receivedHeaders: Record<string, string | string[] | undefined> = {}
  const upstream = await listen(
    createServer(async (request, response) => {
      receivedHeaders = request.headers
      for await (const _chunk of request) {
        // drain
      }
      response.writeHead(200, { 'content-type': 'text/event-stream' })
      response.end('data: {"type":"response.completed"}\n\n')
    })
  )
  const bridge = new CcSwitchProtocolBridge()
  bridges.push(bridge)
  await bridge.start()
  const endpoint = bridge.register({
    authentication: 'api',
    app: 'codex',
    providerId: 'ccs-codex-fixture',
    name: 'xsj-1000',
    baseURL: upstream,
    model: 'gpt-6-astra',
    protocol: 'responses',
    key: 'real-codex-key',
    bearer: true,
    identity: 'c'.repeat(64),
    endpointIdentity: 'd'.repeat(64),
    reasoningLevels: ['low', 'medium', 'high', 'xhigh', 'max']
  })
  const ok = await fetch(`${endpoint.baseURL}/responses`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${endpoint.key}`,
      'content-type': 'application/json',
      'user-agent': 'codex_cli_rs/0.174.0',
      originator: 'codex_cli_rs',
      'openai-beta': 'responses=experimental'
    },
    body: JSON.stringify({ model: 'gpt-6-astra', input: 'hi' })
  })
  expect(ok.status).toBe(200)
  await ok.text()
  expect(receivedHeaders.authorization).toBe('Bearer real-codex-key')
  expect(receivedHeaders['user-agent']).toBe('codex_cli_rs/0.174.0')
  expect(receivedHeaders.originator).toBe('codex_cli_rs')
  expect(receivedHeaders['openai-beta']).toBe('responses=experimental')
})
