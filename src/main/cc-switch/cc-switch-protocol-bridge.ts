import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { once } from 'node:events'
import type { ResolvedCcSwitchProvider } from './cc-switch-provider'
import { getMainHttpClient, type MainHttpClient } from '../network/http-client'
import { getAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import { isCcSwitchModelId } from '../../shared/cc-switch/cc-switch-types'
import { BoundedMap } from '../../shared/collections/bounded-map'
import {
  CODEX_OFFICIAL_CLIENTS_ONLY,
  isCodexClientRestriction
} from '../../shared/agent-session/failures/codex-client-restriction'
import { readFetchResponseTextWithinLimit } from '../../shared/network/fetch-response-body'
import { assertJsonTextStructureWithinLimits } from '../../shared/json-stream/json-text-structure-limit'
import { readModelRequest } from './protocol/model-request-read'
import { writeModelRequest } from './protocol/model-request-write'
import { forwardNativeModelResponse } from './cc-switch-protocol-forward'
import { translateModelResponse } from './cc-switch-protocol-response'
import { CcSwitchReplayStore } from './cc-switch-replay-store'
import {
  ModelProtocolError,
  protocolObject,
  type ModelProtocol
} from './protocol/model-protocol-types'

import { forwardGeminiNativeRequest } from './cc-switch-gemini-passthrough'
import {
  bridgeApiEndpoint,
  buildBridgeUpstreamHeaders,
  codexBridgeTurnKey,
  nativeBridgeProtocol
} from './cc-switch-protocol-headers'

const MAX_REQUEST_BYTES = 32 * 1024 * 1024
const MAX_ERROR_BYTES = 64 * 1024
const MAX_BRIDGE_ROUTES = 512
const MAX_DENIED_TURNS = 128
const MODEL_REQUEST_TIMEOUT_MS = 10 * 60_000
type Route = { provider: ResolvedCcSwitchProvider; token: string; protocol: ModelProtocol }

async function rawRequestBody(request: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = []
  let bytes = 0
  for await (const value of request) {
    const chunk = Buffer.isBuffer(value) ? value : Buffer.from(value)
    bytes += chunk.byteLength
    if (bytes > MAX_REQUEST_BYTES) {
      throw new ModelProtocolError('Model request is too large.', 413)
    }
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

function parseRequestBody(text: string): Record<string, unknown> {
  assertJsonTextStructureWithinLimits(text, { structuralTokens: 1_000_000, nestingDepth: 128 })
  try {
    return protocolObject(JSON.parse(text))
  } catch {
    throw new ModelProtocolError('Invalid model request JSON.')
  }
}

/** Only protocol conversion lives here; agent execution and tools remain owned by the native CLI. */
export class CcSwitchProtocolBridge {
  private readonly routes = new Map<string, Route>()
  private readonly deniedTurns = new BoundedMap<string, true>({ maxEntries: MAX_DENIED_TURNS })
  private readonly server = createServer((request, response) => {
    void this.handle(request, response)
  })
  private origin: string | undefined

  constructor(
    private readonly http: () => MainHttpClient = getMainHttpClient,
    private readonly replay = new CcSwitchReplayStore()
  ) {}

  async start(): Promise<void> {
    this.server.maxConnections = 64
    this.server.requestTimeout = MODEL_REQUEST_TIMEOUT_MS
    this.server.headersTimeout = 15_000
    this.server.on('clientError', (_error, socket) => socket.destroy())
    this.server.listen(0, '127.0.0.1')
    await once(this.server, 'listening')
    const address = this.server.address()
    if (!address || typeof address === 'string') {
      throw new Error('Model protocol bridge did not obtain a local address.')
    }
    this.origin = `http://127.0.0.1:${address.port}`
    this.server.unref()
  }

  register(provider: ResolvedCcSwitchProvider): { baseURL: string; key: string } {
    if (!this.origin) {
      throw new Error('Model protocol bridge is not running.')
    }
    const id = createHash('sha256')
      .update(JSON.stringify([provider.app, provider.endpointIdentity, provider.key]))
      .digest('hex')
    let route = this.routes.get(id)
    if (!route) {
      if (this.routes.size >= MAX_BRIDGE_ROUTES) {
        throw new Error('Too many active model API routes; restart Tavro before adding another.')
      }
      route = {
        provider,
        token: randomBytes(32).toString('hex'),
        protocol: nativeBridgeProtocol(provider)
      }
      this.routes.set(id, route)
    }
    return {
      baseURL: `${this.origin}/bridge/${id}${provider.app === 'codex' ? '/v1' : ''}`,
      key: route.token
    }
  }

  async close(): Promise<void> {
    this.routes.clear()
    this.deniedTurns.clear()
    this.server.closeAllConnections()
    if (this.server.listening) {
      await new Promise<void>((resolve, reject) =>
        this.server.close((error) => (error ? reject(error) : resolve()))
      )
    }
  }

  private async handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const abort = new AbortController()
    response.once('close', () => {
      if (!response.writableFinished) {
        abort.abort()
      }
    })
    request.once('aborted', () => abort.abort())
    request.on('error', () => abort.abort())
    response.on('error', () => abort.abort())
    let route: Route | undefined
    try {
      const rawUrl = request.url ?? ''
      const queryIndex = rawUrl.indexOf('?')
      const pathname = queryIndex !== -1 ? rawUrl.slice(0, queryIndex) : rawUrl
      const search = queryIndex !== -1 ? rawUrl.slice(queryIndex) : ''
      const bridgeMatch = /^\/bridge\/([a-f0-9]{64})(\/.*)$/.exec(pathname)
      route = bridgeMatch ? this.routes.get(bridgeMatch[1]!) : undefined
      const authorization = Buffer.from(
        request.headers.authorization?.replace(/^Bearer /, '') ??
          request.headers['x-api-key']?.toString() ??
          request.headers['x-goog-api-key']?.toString() ??
          ''
      )
      const expected = Buffer.from(route?.token ?? '')
      if (
        !route ||
        request.headers.origin ||
        request.headers.host !== new URL(this.origin!).host ||
        authorization.length !== expected.length ||
        !timingSafeEqual(authorization, expected)
      ) {
        throw new ModelProtocolError('Model route authentication failed.', 401)
      }
      const routePath = bridgeMatch![2]!
      if (route.protocol === 'gemini') {
        const rawBody = request.method === 'POST' ? await rawRequestBody(request) : undefined
        await forwardGeminiNativeRequest({
          request,
          response,
          routePath,
          search,
          provider: route.provider,
          routeToken: route.token,
          rawBody,
          http: this.http(),
          abort: abort.signal,
          timeoutMs: MODEL_REQUEST_TIMEOUT_MS
        })
        return
      }
      const match = /^\/v1\/([^?]*)$/.exec(routePath)
      const operation = route.protocol === 'anthropic' ? 'messages' : 'responses'
      const native = route.protocol === route.provider.protocol
      const nativeAuxiliary =
        native &&
        match?.[1] === `${operation}/${operation === 'messages' ? 'count_tokens' : 'compact'}`
      if (request.method !== 'POST' || (match?.[1] !== operation && !nativeAuxiliary)) {
        throw new ModelProtocolError(
          'This model API operation is not supported by the selected protocol.',
          404
        )
      }
      const rawText = (await rawRequestBody(request)).toString('utf8')
      const body = parseRequestBody(rawText)
      if (!isCcSwitchModelId(body.model)) {
        throw new ModelProtocolError('Invalid selected model ID.')
      }
      const provider = route.provider
      const turnKey =
        route.protocol === 'responses'
          ? codexBridgeTurnKey(request.headers, pathname, body.model)
          : undefined
      if (turnKey && this.deniedTurns.has(turnKey)) {
        throw new ModelProtocolError(CODEX_OFFICIAL_CLIENTS_ONLY, 403)
      }
      const headers = buildBridgeUpstreamHeaders(provider, route.protocol, native, request.headers)
      const replay = native
        ? undefined
        : await this.replay.prepare(provider, body.model, body, route.protocol)
      const modelRequest = native
        ? undefined
        : readModelRequest(body, route.protocol, replay!.resolve)
      const http = this.http()
      const send = provider.app === 'claude' && http.fetchClaude ? http.fetchClaude : http.fetch
      const suffix = nativeAuxiliary
        ? `/${operation === 'messages' ? 'count_tokens' : 'compact'}`
        : ''
      const contentType =
        native &&
        typeof request.headers['content-type'] === 'string' &&
        request.headers['content-type'].trim()
          ? request.headers['content-type']
          : 'application/json'
      const accept =
        native && typeof request.headers.accept === 'string' && request.headers.accept.trim()
          ? request.headers.accept
          : 'text/event-stream'
      const upstream = await send(`${bridgeApiEndpoint(provider, body.model)}${suffix}`, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.any([abort.signal, AbortSignal.timeout(MODEL_REQUEST_TIMEOUT_MS)]),
        headers: { ...headers, 'content-type': contentType, accept },
        body: modelRequest
          ? JSON.stringify(writeModelRequest(modelRequest, provider.protocol))
          : rawText
      })
      if (!upstream.ok) {
        const detail = await readFetchResponseTextWithinLimit(upstream, MAX_ERROR_BYTES)
        if (route.protocol === 'responses' && isCodexClientRestriction(upstream.status, detail)) {
          if (turnKey) {
            this.deniedTurns.set(turnKey, true)
          }
          throw new ModelProtocolError(CODEX_OFFICIAL_CLIENTS_ONLY, upstream.status)
        }
        throw new ModelProtocolError(
          `Model API returned HTTP ${upstream.status}: ${detail}`,
          upstream.status
        )
      }
      if (!modelRequest) {
        await forwardNativeModelResponse(upstream, response, abort.signal)
        return
      }
      await translateModelResponse(
        upstream,
        response,
        modelRequest,
        provider.protocol,
        route.protocol,
        replay!,
        abort.signal
      )
    } catch (error) {
      if (response.destroyed) {
        return
      }
      const raw = error instanceof Error ? error.message : 'Model protocol conversion failed.'
      const message = route
        ? raw.replaceAll(route.provider.key, '[redacted]').replaceAll(route.token, '[redacted]')
        : raw
      const payload =
        route?.protocol === 'responses'
          ? {
              type: 'error',
              code: 'model_protocol_error',
              message,
              error: { type: 'api_error', message }
            }
          : { type: 'error', error: { type: 'api_error', message } }
      if (response.headersSent) {
        response.end(`event: error\ndata: ${JSON.stringify(payload)}\n\n`)
      } else {
        response.writeHead(error instanceof ModelProtocolError ? error.status : 502, {
          'content-type': 'application/json'
        })
        response.end(JSON.stringify(payload))
      }
    }
  }
}

let bridge: Promise<CcSwitchProtocolBridge> | undefined

export async function ccSwitchProtocolEndpoint(
  provider: ResolvedCcSwitchProvider
): Promise<{ baseURL: string; key: string }> {
  bridge ??= (async () => {
    const environment = getAppEnvironment()
    const current = new CcSwitchProtocolBridge()
    await current.start()
    environment.onWillQuit(() => {
      void current
        .close()
        .catch((error) => console.error('[cc-switch] Model bridge shutdown failed', error))
    })
    return current
  })().catch((error) => {
    bridge = undefined
    throw error
  })
  return (await bridge).register(provider)
}
