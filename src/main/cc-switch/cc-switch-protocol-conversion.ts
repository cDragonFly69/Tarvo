import type { IncomingMessage, ServerResponse } from 'node:http'
import { isCcSwitchModelId } from '../../shared/cc-switch/cc-switch-types'
import { BoundedMap } from '../../shared/collections/bounded-map'
import {
  CODEX_OFFICIAL_CLIENTS_ONLY,
  isCodexClientRestriction
} from '../../shared/agent-session/failures/codex-client-restriction'
import { readFetchResponseTextWithinLimit } from '../../shared/network/fetch-response-body'
import { assertJsonTextStructureWithinLimits } from '../../shared/json-stream/json-text-structure-limit'
import type { MainHttpClient } from '../network/http-client'
import type { ResolvedCcSwitchProvider } from './cc-switch-provider'
import { readModelRequest } from './protocol/model-request-read'
import { writeModelRequest } from './protocol/model-request-write'
import { forwardNativeModelResponse } from './cc-switch-protocol-forward'
import { translateModelResponse } from './cc-switch-protocol-response'
import type { CcSwitchReplayStore } from './cc-switch-replay-store'
import {
  ModelProtocolError,
  protocolObject,
  type ModelProtocol
} from './protocol/model-protocol-types'
import { forwardGeminiNativeRequest } from './cc-switch-gemini-passthrough'
import {
  bridgeApiEndpoint,
  buildBridgeUpstreamHeaders,
  codexBridgeTurnKey
} from './cc-switch-protocol-headers'

export const MAX_REQUEST_BYTES = 32 * 1024 * 1024
const MAX_ERROR_BYTES = 64 * 1024
const MAX_DENIED_TURNS = 128
const MODEL_REQUEST_TIMEOUT_MS = 10 * 60_000

export type ConversionRoute = {
  provider: ResolvedCcSwitchProvider
  token: string
  protocol: ModelProtocol
}

export type ConversionContext = {
  http: () => MainHttpClient
  replay: CcSwitchReplayStore
  deniedTurns: BoundedMap<string, true>
}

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

export function createConversionDeniedTurns(): BoundedMap<string, true> {
  return new BoundedMap<string, true>({ maxEntries: MAX_DENIED_TURNS })
}

export async function handleConversionRequest(args: {
  request: IncomingMessage
  response: ServerResponse
  route: ConversionRoute
  routePath: string
  pathname: string
  search: string
  context: ConversionContext
  abort: AbortSignal
}): Promise<void> {
  const { request, response, route, routePath, pathname, search, context, abort } = args
  const { provider, token, protocol } = route
  if (protocol === 'gemini') {
    const rawBody = request.method === 'POST' ? await rawRequestBody(request) : undefined
    await forwardGeminiNativeRequest({
      request,
      response,
      routePath,
      search,
      provider,
      routeToken: token,
      rawBody,
      http: context.http(),
      abort,
      timeoutMs: MODEL_REQUEST_TIMEOUT_MS
    })
    return
  }
  const match = /^\/v1\/([^?]*)$/.exec(routePath)
  const operation = protocol === 'anthropic' ? 'messages' : 'responses'
  const native = protocol === provider.protocol
  const nativeAuxiliary =
    native && match?.[1] === `${operation}/${operation === 'messages' ? 'count_tokens' : 'compact'}`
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
  const turnKey =
    protocol === 'responses' ? codexBridgeTurnKey(request.headers, pathname, body.model) : undefined
  if (turnKey && context.deniedTurns.has(turnKey)) {
    throw new ModelProtocolError(CODEX_OFFICIAL_CLIENTS_ONLY, 403)
  }
  const headers = buildBridgeUpstreamHeaders(provider, protocol, native, request.headers)
  const replay = native
    ? undefined
    : await context.replay.prepare(provider, body.model, body, protocol)
  const modelRequest = native ? undefined : readModelRequest(body, protocol, replay!.resolve)
  const http = context.http()
  const send = provider.app === 'claude' && http.fetchClaude ? http.fetchClaude : http.fetch
  const suffix = nativeAuxiliary ? `/${operation === 'messages' ? 'count_tokens' : 'compact'}` : ''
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
    signal: AbortSignal.any([abort, AbortSignal.timeout(MODEL_REQUEST_TIMEOUT_MS)]),
    headers: { ...headers, 'content-type': contentType, accept },
    body: modelRequest
      ? JSON.stringify(writeModelRequest(modelRequest, provider.protocol))
      : rawText
  })
  if (!upstream.ok) {
    const detail = await readFetchResponseTextWithinLimit(upstream, MAX_ERROR_BYTES)
    if (protocol === 'responses' && isCodexClientRestriction(upstream.status, detail)) {
      if (turnKey) {
        context.deniedTurns.set(turnKey, true)
      }
      throw new ModelProtocolError(CODEX_OFFICIAL_CLIENTS_ONLY, upstream.status)
    }
    throw new ModelProtocolError(
      `Model API returned HTTP ${upstream.status}: ${detail}`,
      upstream.status
    )
  }
  if (!modelRequest) {
    await forwardNativeModelResponse(upstream, response, abort)
    return
  }
  await translateModelResponse(
    upstream,
    response,
    modelRequest,
    provider.protocol,
    protocol,
    replay!,
    abort
  )
}

export function writeConversionError(
  response: ServerResponse,
  route: ConversionRoute | undefined,
  error: unknown
): void {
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
