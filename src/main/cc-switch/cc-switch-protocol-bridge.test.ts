import { once } from 'node:events'
import { createServer, request as httpRequest } from 'node:http'
import { afterEach, expect, it } from 'vitest'
import { CcSwitchProtocolBridge } from './cc-switch-protocol-bridge'
import {
  buildBridgeUpstreamHeaders,
  DSH_ANTHROPIC_COMPAT_USER_AGENT,
  nativeBridgeProtocol
} from './cc-switch-protocol-headers'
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

function rawPostStatus(
  url: string,
  headers: Record<string, string>,
  body: string
): Promise<number> {
  return new Promise((resolve, reject) => {
    const request = httpRequest(url, { method: 'POST', headers }, (response) => {
      response.resume()
      response.on('end', () => resolve(response.statusCode ?? 0))
    })
    request.on('error', reject)
    request.end(body)
  })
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
    expect(await rawPostStatus(url, headers, body)).toBe(401)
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

it('preserves Codex official client headers and raw body on native responses passthrough', async () => {
  let receivedHeaders: Record<string, string | string[] | undefined> = {}
  let receivedBody = ''
  const upstream = await listen(
    createServer(async (request, response) => {
      receivedHeaders = request.headers
      for await (const chunk of request) {
        receivedBody += chunk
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
    model: 'gpt-6.3-astra',
    protocol: 'responses',
    key: 'real-codex-key',
    bearer: true,
    identity: 'c'.repeat(64),
    endpointIdentity: 'd'.repeat(64),
    reasoningLevels: ['low', 'medium', 'high', 'xhigh', 'max']
  })
  const rawPayload = '{ "model": "gpt-6.3-astra", "input": "hi", "stream": true }'
  const turnMetadata = JSON.stringify({
    session_id: '01a27309-415f-75e2-8f72-0a69235ce621',
    thread_id: '01a27309-415f-75e2-8f72-0a69235ce621',
    turn_id: '01a27309-4b64-7551-a84b-41cafa003d59'
  })
  const ok = await fetch(`${endpoint.baseURL}/responses`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${endpoint.key}`,
      'content-type': 'application/json',
      accept: 'text/event-stream',
      'user-agent': 'codex_cli_rs/0.177.4 (Mac OS 27.2.1; arm64) unknown (codex_cli_rs; 0.0.0)',
      originator: 'codex_cli_rs',
      'openai-beta': 'responses=experimental',
      'session-id': '01a27309-415f-75e2-8f72-0a69235ce621',
      'thread-id': '01a27309-415f-75e2-8f72-0a69235ce621',
      'x-client-request-id': '01a27309-415f-75e2-8f72-0a69235ce621',
      'x-codex-beta-features': 'remote_compaction_v2',
      'x-codex-exclude': 'tools,usage.attribution',
      'x-codex-exclude-stream-fields': 'delta.sequence_number',
      'x-codex-turn-metadata': turnMetadata,
      'x-codex-window-id': '01a27309-415f-75e2-8f72-0a69235ce621:0',
      'x-openai-internal-codex-responses-lite': 'true',
      cookie: 'should-not-forward=1'
    },
    body: rawPayload
  })
  expect(ok.status).toBe(200)
  await ok.text()
  expect(receivedHeaders.authorization).toBe('Bearer real-codex-key')
  expect(receivedHeaders['user-agent']).toBe(
    'codex_cli_rs/0.177.4 (Mac OS 27.2.1; arm64) unknown (codex_cli_rs; 0.0.0)'
  )
  expect(receivedHeaders.originator).toBe('codex_cli_rs')
  expect(receivedHeaders['openai-beta']).toBe('responses=experimental')
  expect(receivedHeaders['session-id']).toBe('01a27309-415f-75e2-8f72-0a69235ce621')
  expect(receivedHeaders['thread-id']).toBe('01a27309-415f-75e2-8f72-0a69235ce621')
  expect(receivedHeaders['x-client-request-id']).toBe('01a27309-415f-75e2-8f72-0a69235ce621')
  expect(receivedHeaders['x-codex-beta-features']).toBe('remote_compaction_v2')
  expect(receivedHeaders['x-codex-exclude']).toBe('tools,usage.attribution')
  expect(receivedHeaders['x-codex-exclude-stream-fields']).toBe('delta.sequence_number')
  expect(receivedHeaders['x-codex-turn-metadata']).toBe(turnMetadata)
  expect(receivedHeaders['x-codex-window-id']).toBe('01a27309-415f-75e2-8f72-0a69235ce621:0')
  expect(receivedHeaders['x-openai-internal-codex-responses-lite']).toBe('true')
  expect(receivedHeaders.cookie).toBeUndefined()
  expect(receivedBody).toBe(rawPayload)
})

it('short-circuits repeated Codex 403 official-client refusals within the same turn without hitting upstream again', async () => {
  let upstreamHits = 0
  const upstream = await listen(
    createServer(async (request, response) => {
      upstreamHits++
      for await (const _chunk of request) {
        // drain
      }
      response.writeHead(403, { 'content-type': 'application/json' })
      response.end(
        '{"error":{"message":"This account only allows Codex official clients","type":"forbidden_error"}}' +
          'event: response.failed\ndata: {"type":"response.failed","sequence_number":0}\n\n'
      )
    })
  )
  const bridge = new CcSwitchProtocolBridge()
  bridges.push(bridge)
  await bridge.start()
  const endpoint = bridge.register({
    authentication: 'api',
    app: 'codex',
    providerId: 'ccs-codex-restricted',
    name: 'restricted-fixture',
    baseURL: upstream,
    model: 'gpt-6.3-astra',
    protocol: 'responses',
    key: 'restricted-key',
    bearer: true,
    identity: 'e'.repeat(64),
    endpointIdentity: 'f'.repeat(64),
    reasoningLevels: []
  })
  const makeRequest = (turnId: string) =>
    fetch(`${endpoint.baseURL}/responses`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${endpoint.key}`,
        'content-type': 'application/json',
        'x-codex-turn-metadata': JSON.stringify({ thread_id: 'thread-1', turn_id: turnId })
      },
      body: JSON.stringify({ model: 'gpt-6.3-astra', input: 'hi' })
    })

  const first = await makeRequest('turn-1')
  expect(first.status).toBe(403)
  const firstBody = await first.text()
  expect(firstBody).toContain('This account only allows Codex official clients')
  expect(firstBody).not.toContain('response.failed')
  expect(upstreamHits).toBe(1)

  const retry = await makeRequest('turn-1')
  expect(retry.status).toBe(403)
  await retry.text()
  expect(upstreamHits).toBe(1)

  const nextTurn = await makeRequest('turn-2')
  expect(nextTurn.status).toBe(403)
  await nextTurn.text()
  expect(upstreamHits).toBe(2)
})

it('strips hop-by-hop provider custom headers while keeping Codex client headers', () => {
  const provider = {
    authentication: 'api',
    app: 'codex',
    providerId: 'headers-fixture',
    name: 'headers-fixture',
    baseURL: 'https://upstream.synthetic.invalid',
    model: 'gpt-6.3-astra',
    protocol: 'responses',
    key: 'real-codex-key',
    bearer: true,
    identity: '1'.repeat(64),
    endpointIdentity: '2'.repeat(64),
    reasoningLevels: [],
    customHeaders: {
      connection: 'close',
      host: 'evil.example',
      'content-length': '1',
      'proxy-authorization': 'Basic c2VjcmV0',
      'x-provider-tag': 'kept'
    }
  } satisfies ResolvedCcSwitchProvider
  const headers = buildBridgeUpstreamHeaders(provider, 'responses', true, {
    'user-agent': 'codex_cli_rs/0.177.4',
    originator: 'codex_cli_rs',
    'x-codex-window-id': 'window:0'
  })
  expect(headers.Authorization).toBe('Bearer real-codex-key')
  expect(headers['user-agent']).toBe('codex_cli_rs/0.177.4')
  expect(headers.originator).toBe('codex_cli_rs')
  expect(headers['x-codex-window-id']).toBe('window:0')
  expect(headers['x-provider-tag']).toBe('kept')
  expect(headers.connection).toBeUndefined()
  expect(headers.host).toBeUndefined()
  expect(headers['content-length']).toBeUndefined()
  expect(headers['proxy-authorization']).toBeUndefined()
})

it('rewrites DSH deepseek-harness User-Agent for Anthropic gateways like agentrouter while honoring explicit customHeaders', async () => {
  const baseProvider = {
    authentication: 'api',
    app: 'dsh',
    providerId: 'ccs-agentrouter',
    name: 'agentrouter',
    baseURL: 'https://agentrouter.org',
    model: 'agentrouter/deepseek-v4.1-flash',
    protocol: 'anthropic',
    key: 'real-agentrouter-key',
    bearer: false,
    identity: '3'.repeat(64),
    endpointIdentity: '4'.repeat(64),
    reasoningLevels: []
  } satisfies ResolvedCcSwitchProvider

  expect(nativeBridgeProtocol(baseProvider)).toBe('anthropic')

  const defaultHeaders = buildBridgeUpstreamHeaders(baseProvider, 'anthropic', true, {
    'user-agent':
      'deepseek-harness/0.4.0-rc.1 (+https://github.com/deepseek-ai/deepseek-harness) dsh-profile/acp',
    'anthropic-version': '2023-06-01'
  })
  expect(defaultHeaders['x-api-key']).toBe('real-agentrouter-key')
  expect(defaultHeaders['user-agent']).toBe(DSH_ANTHROPIC_COMPAT_USER_AGENT)
  expect(defaultHeaders['anthropic-version']).toBe('2023-06-01')

  const customHeaders = buildBridgeUpstreamHeaders(
    {
      ...baseProvider,
      customHeaders: { 'User-Agent': 'custom-gateway-agent/1.0' }
    },
    'anthropic',
    true,
    {
      'user-agent':
        'deepseek-harness/0.4.0-rc.1 (+https://github.com/deepseek-ai/deepseek-harness) dsh-profile/acp'
    }
  )
  expect(customHeaders['User-Agent']).toBe('custom-gateway-agent/1.0')
  expect(customHeaders['user-agent']).toBeUndefined()

  let receivedHeaders: Record<string, string | string[] | undefined> = {}
  const upstream = createServer((request, response) => {
    receivedHeaders = request.headers
    let raw = ''
    request.on('data', (chunk) => {
      raw += String(chunk)
    })
    request.on('end', () => {
      if (!String(request.headers['user-agent'] ?? '').startsWith('claude-cli/')) {
        response.writeHead(401, { 'content-type': 'application/json' })
        response.end(
          JSON.stringify({
            error: { message: 'unauthorized client detected' },
            message: 'UNAUTHENTICATED',
            success: false,
            type: 'unauthorized_client_error'
          })
        )
        return
      }
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end(JSON.stringify({ id: 'msg_ok', type: 'message', echoBytes: raw.length }))
    })
  })
  const upstreamURL = await listen(upstream)

  const bridge = new CcSwitchProtocolBridge()
  bridges.push(bridge)
  await bridge.start()
  const endpoint = bridge.register({
    ...baseProvider,
    baseURL: upstreamURL
  })

  const reply = await fetch(`${endpoint.baseURL}/v1/messages?beta=true`, {
    method: 'POST',
    headers: {
      'x-api-key': endpoint.key,
      'content-type': 'application/json',
      'anthropic-version': '2023-06-01',
      'user-agent':
        'deepseek-harness/0.4.0-rc.1 (+https://github.com/deepseek-ai/deepseek-harness) dsh-profile/acp'
    },
    body: JSON.stringify({
      model: 'deepseek-v4.1-flash',
      max_tokens: 16,
      messages: [{ role: 'user', content: '你好' }]
    })
  })
  expect(reply.status).toBe(200)
  expect(receivedHeaders['x-api-key']).toBe('real-agentrouter-key')
  expect(receivedHeaders['user-agent']).toBe(DSH_ANTHROPIC_COMPAT_USER_AGENT)
})

it('strips forbidden auth/media customHeaders, preserves custom anthropic-version, and skips DSH UA rewrite for official api.anthropic.com', () => {
  const provider = {
    authentication: 'api',
    app: 'dsh',
    providerId: 'ccs-custom',
    name: 'custom-gateway',
    baseURL: 'https://gateway.example.com',
    model: 'custom/deepseek-v4',
    protocol: 'anthropic',
    key: 'real-gateway-key',
    bearer: false,
    customHeaders: {
      Authorization: 'Bearer forged',
      'X-API-Key': 'forged-key',
      'X-Goog-Api-Key': 'forged-google',
      'Content-Type': 'text/plain',
      Accept: 'text/html',
      'Anthropic-Version': '2024-06-01',
      'X-Custom-Tenant': 'team-a'
    },
    identity: '5'.repeat(64),
    endpointIdentity: '6'.repeat(64),
    reasoningLevels: []
  } satisfies ResolvedCcSwitchProvider

  const headers = buildBridgeUpstreamHeaders(provider, 'anthropic', true, {
    'user-agent': 'deepseek-harness/0.4.0'
  })
  expect(headers['x-api-key']).toBe('real-gateway-key')
  expect(headers.Authorization).toBeUndefined()
  expect(headers['X-API-Key']).toBeUndefined()
  expect(headers['X-Goog-Api-Key']).toBeUndefined()
  expect(headers['Content-Type']).toBeUndefined()
  expect(headers.Accept).toBeUndefined()
  expect(headers['Anthropic-Version']).toBe('2024-06-01')
  expect(headers['anthropic-version']).toBeUndefined()
  expect(headers['X-Custom-Tenant']).toBe('team-a')
  expect(headers['user-agent']).toBe(DSH_ANTHROPIC_COMPAT_USER_AGENT)

  const officialHeaders = buildBridgeUpstreamHeaders(
    {
      ...provider,
      baseURL: 'https://api.anthropic.com',
      customHeaders: undefined
    },
    'anthropic',
    true,
    { 'user-agent': 'deepseek-harness/0.4.0' }
  )
  expect(officialHeaders['user-agent']).toBe('deepseek-harness/0.4.0')
  expect(officialHeaders['anthropic-version']).toBe('2023-06-01')
})
