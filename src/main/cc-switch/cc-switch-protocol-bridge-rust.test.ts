import { once } from 'node:events'
import { createServer, request as httpRequest, type IncomingHttpHeaders } from 'node:http'
import type { AddressInfo } from 'node:net'
import { createServer as createTlsServer } from 'node:tls'
import { gzipSync } from 'node:zlib'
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

function rawPost(
  url: string,
  headers: Record<string, string>,
  body: string
): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const request = httpRequest(url, { method: 'POST', headers }, (response) => {
      let text = ''
      response.setEncoding('utf8')
      response.on('data', (chunk: string) => {
        text += chunk
      })
      response.on('end', () => resolve({ status: response.statusCode ?? 0, text }))
      response.on('error', reject)
    })
    request.on('error', reject)
    request.end(body)
  })
}

it('matches Codex accept-encoding, strips hop-by-hop headers and decodes compressed SSE', async () => {
  await withProxyEnv({ HTTPS_PROXY: 'http://127.0.0.1:9' }, async () => {
    let seenHeaders: IncomingHttpHeaders = {}
    let seenBody = ''
    const upstream = await listen(
      createServer(async (request, response) => {
        seenHeaders = request.headers
        for await (const chunk of request) {
          seenBody += chunk.toString('utf8')
        }
        response.writeHead(200, {
          'content-type': 'text/event-stream',
          'content-encoding': 'gzip'
        })
        response.end(
          gzipSync(Buffer.from('data: {"type":"response.completed","release":"GZIP_OK"}\n\n'))
        )
      })
    )
    const bridge = new CcSwitchProtocolBridge()
    bridges.push(bridge)
    await bridge.start()
    const endpoint = bridge.register({
      ...codexProvider(upstream),
      customHeaders: {
        connection: 'close',
        host: 'evil.example',
        'content-length': '1',
        'x-provider-tag': 'kept'
      }
    })
    const rawBody = '{"model":"gpt-6.3-astra","input":"hi","stream":true}'
    const response = await rawPost(
      `${endpoint.baseURL}/responses`,
      {
        authorization: `Bearer ${endpoint.key}`,
        'content-type': 'application/json',
        accept: 'text/event-stream',
        'accept-encoding': 'zstd,gzip',
        'user-agent': 'codex_cli_rs/0.177.4 (Mac OS 27.2.1; arm64) unknown (codex_cli_rs; 0.0.0)',
        originator: 'codex_cli_rs',
        'x-codex-beta-features': 'remote_compaction_v2',
        connection: 'keep-alive, x-hop-token',
        'keep-alive': 'timeout=5',
        'proxy-connection': 'keep-alive',
        te: 'trailers',
        upgrade: 'websocket',
        'x-hop-token': 'must-not-forward'
      },
      rawBody
    )
    expect(response.status).toBe(200)
    expect(response.text).toContain('GZIP_OK')
    expect(seenBody).toBe(rawBody)
    expect(seenHeaders['accept-encoding']).toBe('zstd,gzip')
    expect(seenHeaders['x-codex-beta-features']).toBe('remote_compaction_v2')
    expect(seenHeaders['x-provider-tag']).toBe('kept')
    expect(seenHeaders.host).not.toBe('evil.example')
    expect(seenHeaders.upgrade).toBeUndefined()
    expect(seenHeaders['proxy-connection']).toBeUndefined()
    expect(seenHeaders['keep-alive']).toBeUndefined()
    expect(seenHeaders.te).toBeUndefined()
    expect(seenHeaders['x-hop-token']).toBeUndefined()
  })
})

it('returns the full redacted transport error chain when the upstream is unreachable', async () => {
  await withProxyEnv({ HTTPS_PROXY: 'http://127.0.0.1:9' }, async () => {
    const endpoint = await startBridge('http://route-user:route-pass@127.0.0.1:1')
    const response = await fetch(`${endpoint.baseURL}/responses`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${endpoint.key}`,
        'content-type': 'application/json'
      },
      body: JSON.stringify({ model: 'gpt-6.3-astra', input: 'hi' })
    })
    expect(response.status).toBe(502)
    const text = await response.text()
    expect(text).toContain('error sending request for url')
    expect(text).toMatch(/connection refused|tcp connect error|client error \(connect\)/i)
    expect(text).not.toContain('route-user')
    expect(text).not.toContain('route-pass')
    expect(text).not.toContain('rust-bridge-secret-key')
    expect(text).not.toContain(endpoint.key)
  })
})

const TLS_CERT = `-----BEGIN CERTIFICATE-----
MIIDBDCCAeygAwIBAgIUKeA/b32BJVrPZjVbJyFFrBfio74wDQYJKoZIhvcNAQEL
BQAwFDESMBAGA1UEAwwJbG9jYWxob3N0MB4XDTI2MTIxNTA4MTIxOFoXDTM2MTIx
MjA4MTIxOFowFDESMBAGA1UEAwwJbG9jYWxob3N0MIIBIjANBgkqhkiG9w0BAQEF
AAOCAQ8AMIIBCgKCAQEAuazIJ0cULhIDouFGmwxT2z64MxtGktrzivyr5IA5wfEJ
qLd9S3DOzYk8i2sjCKIhqENw++QxVuMYwuOdALWS5abBDzTT2gvONQT/Vpw/OKll
1AiapZGGbUnUAjLG2do++welKcaIxxwko618aMRRlyPXVzFrfzlccpbno375aBrv
iVL3J0PfQjVOUS9PRqneZxNgvt8ET2p3QvqstSKkvrIs/0DnM9/yecQSvDn595co
QAtikzygxClWuO4sJLXq4oKPuIxoo1/12XoVSwl8Xra7mnGebGWMLuNcIWVPIqYy
9kwqAJRvtUAlam9ZWPnrECQVC1rIWGEGC83oULngIwIDAQABo04wTDAdBgNVHQ4E
FgQUrYPh6vBr/+VJCNnFtzp2Tcvlk8UwDwYDVR0TAQH/BAUwAwEB/zAaBgNVHREE
EzARgglsb2NhbGhvc3SHBH8AAAEwDQYJKoZIhvcNAQELBQADggEBAI3APzL8EhOJ
Bnnw4Q/QK5iQE61T2kzYQr2mqzM7AG3JYG8KkP+hZ/to6PLgpHpMlt0cz8d4SvOn
nZh2nr8nzWi+Y22C4tcMSphkYt4LfgixEJqrurP2hEA5+JcsWF23ureyjHHY/0IL
ORflVs/28BEzQD2lrOlh7wRE8KR9gasC7lg0Aw7Hc+SAo5YaM2PwNgJiLKoH5q+y
P4mc3R/stJ9X5N7ra3IAZBOmdJDNrCdwP7lUsuUSNapAQoRYFPFaceJo2rAtxrnA
DI0F1Kwr52SGyvNlpBPEpzgmpmVAbb5nFP+FUM953ilVJ6UumisDXOsR72qHv/ex
hPbIL6DFKq0=
-----END CERTIFICATE-----`
const TLS_KEY = `-----BEGIN PRIVATE KEY-----
MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC5rMgnRxQuEgOi
4UabDFPbPrgzG0aS2vOK/KvkgDnB8Qmot31LcM7NiTyLayMIoiGoQ3D75DFW4xjC
450AtZLlpsEPNNPaC841BP9WnD84qWXUCJqlkYZtSdQCMsbZ2j77B6UpxojHHCSj
rXxoxFGXI9dXMWt/OVxyluejfvloGu+JUvcnQ99CNU5RL09Gqd5nE2C+3wRPandC
+qy1IqS+siz/QOcz3/J5xBK8Ofn3lyhAC2KTPKDEKVa47iwkterigo+4jGijX/XZ
ehVLCXxetruacZ5sZYwu41whZU8ipjL2TCoAlG+1QCVqb1lY+esQJBULWshYYQYL
zehQueAjAgMBAAECggEAAg8P6YH79jM3iU4gYP/zsbBe2elsajZCUa3rXzoqw2NF
8HIXnuDUpWo0DfaCQ3C+ZcxY2How/KrByTtwr/BtFt3Qyzd41+fRaAlMcx+CNfS7
tWx8M05k5Ey9+WF3W5tBBborRmADGUFPIkxLEl0ghUgEKPcNa/8GiIC/qpjx8Nap
L6W4u9d75cXQVqBfJt3WzbmiB5JCnenDyhkkxTPZBQQz6JTb99U5McEeUylNdgU8
h5bGejIqkHuBF/Gaaouak875kF0J5XrOxnICL7+TONxq22iwduMBm2K7Tr22a2Mj
xHUFRI7lZkVzvkOo1eNloGNr1SyrdJRhLGWTacusUQKBgQDgMEgTJcMLfCl70gF8
ZeAbqXEVg8XKvFLQTokEF1C/blIIhJBp81riJNoyWAUJFlzraAC47vxhOUQdlMgc
8dP84JtruUJT8V2JuTksODV0lEWrueeAz/Kmf771Uco+62psJsxP6QY8vblpg9Ke
dDBihVFcgeBN5LJRYZF6Lr0rsQKBgQDUBXrH1iq3gEGKaBntfyzd6fkKYAVTTNrQ
HSfVF8Wg8xWpijx3gz5+NwAu2cmPFFgFzymawBnLIgiQqkwMiiJ1fS58i9jffrdn
NeyibADQt5S0xNWMMw7IPJFmC6lzPbHONaD+ESgfvnlysRmu1DgAmoSUCud/Zs/f
H2vg4SxCEwKBgEYmdXcgWs7ONEDdbr+ZNS4SsCL2T77nfNZXrMIN9aNhBuRJbtLo
ZijbNTeJmVHFoJ+8tHUpuulFPQ4wjwmXlijLs3ZayulvXkCJJ92xXPC0sLRSgKEq
8Jeu43bp9+oGSg+7eDUNCnmZOFpO+GnCm51IcDQNI73b8PxMFnRwCZuRAoGBANBC
SaY9clwo+TfwpXcpsnKQPnW4d8Ko/U3rNZMU9KTx4VdVV6u1GQ91CxL6Dggi3Ytn
P+CnzS5A0dT30heHH+3z9lOUMoTlvVT+HOA14l8h1En0BibeiCibhd6Mmfd+pEZ/
WxH03ErCGB1WZHncLt446P1Z8Kat4IW0IY0U4RpNAoGAAO8+Z34Vn6jbwwcJ3fSi
j4iol46PwrOx/BSWauwP6m9aj/O3pSxll17SEOBWxTVhVabtcO7ypoqicQMD/V9u
veKL7/0gJ/LhD5fJNE4UO0H1JxPfqzZmroOM0rhKvPf+9IylOArgoLxL4gBJ18Ba
/aC2CpI6yL6A896W2n9ZQG4=
-----END PRIVATE KEY-----`

it('offers HTTP/2 ALPN and exposes TLS verification failures in the error chain', async () => {
  await withProxyEnv({ HTTPS_PROXY: 'http://127.0.0.1:9' }, async () => {
    const tlsServer = createTlsServer({ key: TLS_KEY, cert: TLS_CERT, ALPNProtocols: ['h2'] })
    tlsServer.on('tlsClientError', () => undefined)
    await new Promise<void>((resolve) => tlsServer.listen(0, '127.0.0.1', () => resolve()))
    const port = (tlsServer.address() as AddressInfo).port
    try {
      const endpoint = await startBridge(`https://127.0.0.1:${port}`)
      const response = await fetch(`${endpoint.baseURL}/responses`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${endpoint.key}`,
          'content-type': 'application/json'
        },
        body: JSON.stringify({ model: 'gpt-6.3-astra', input: 'hi' })
      })
      expect(response.status).toBe(502)
      const text = await response.text()
      expect(text).toMatch(/certificate|UnknownIssuer|invalid peer/i)
      expect(text).not.toMatch(/application protocol|no_application_protocol/i)
    } finally {
      tlsServer.close()
    }
  })
})
