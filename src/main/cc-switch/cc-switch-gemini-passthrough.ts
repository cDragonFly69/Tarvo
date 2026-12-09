import type { IncomingMessage, ServerResponse } from 'node:http'
import type { MainHttpClient } from '../network/http-client'
import { readFetchResponseTextWithinLimit } from '../../shared/network/fetch-response-body'
import type { ResolvedCcSwitchProvider } from './cc-switch-provider'
import { forwardNativeModelResponse } from './cc-switch-protocol-forward'
import { ModelProtocolError } from './protocol/model-protocol-types'

const MAX_ERROR_BYTES = 64 * 1024

export function geminiNativeEndpoint(
  provider: ResolvedCcSwitchProvider,
  upstreamPath: string
): string {
  const base = new URL(provider.baseURL)
  const baseWithoutSlash = provider.baseURL.replace(/\/+$/, '')
  const normalizedPath = upstreamPath.startsWith('/') ? upstreamPath : `/${upstreamPath}`
  if (/\/v1(?:alpha|beta)?\/?$/.test(base.pathname)) {
    return `${baseWithoutSlash}${normalizedPath.replace(/^\/v1(?:alpha|beta)?(?=\/|$)/, '')}`
  }
  return `${baseWithoutSlash}${normalizedPath}`
}

export async function forwardGeminiNativeRequest(args: {
  request: IncomingMessage
  response: ServerResponse
  routePath: string
  search: string
  provider: ResolvedCcSwitchProvider
  routeToken: string
  rawBody: Buffer | undefined
  http: MainHttpClient
  abort: AbortSignal
  timeoutMs: number
}): Promise<void> {
  const { request, response, routePath, search, provider, routeToken, rawBody, http, abort } = args
  if (provider.protocol !== 'gemini') {
    throw new ModelProtocolError(
      'Antigravity bridge only forwards native Gemini API providers.',
      400
    )
  }
  const method = request.method ?? 'GET'
  if (
    (method !== 'POST' && method !== 'GET') ||
    !/^\/(?:v1(?:alpha|beta)?\/)?models(?:\/|$)/.test(routePath)
  ) {
    throw new ModelProtocolError(
      'This model API operation is not supported by the selected protocol.',
      404
    )
  }
  const headers: Record<string, string> = {
    ...provider.customHeaders,
    'x-goog-api-key': provider.key
  }
  if (typeof request.headers['content-type'] === 'string') {
    headers['content-type'] = request.headers['content-type']
  } else if (method === 'POST') {
    headers['content-type'] = 'application/json'
  }
  if (typeof request.headers.accept === 'string') {
    headers.accept = request.headers.accept
  }
  const upstream = await http.fetch(`${geminiNativeEndpoint(provider, routePath)}${search}`, {
    method,
    redirect: 'error',
    signal: AbortSignal.any([abort, AbortSignal.timeout(args.timeoutMs)]),
    headers,
    ...(rawBody !== undefined ? { body: new Uint8Array(rawBody) } : {})
  })
  if (!upstream.ok) {
    const detail = await readFetchResponseTextWithinLimit(upstream, MAX_ERROR_BYTES)
    response.writeHead(upstream.status, {
      'content-type': upstream.headers.get('content-type') ?? 'application/json',
      'cache-control': 'no-store'
    })
    response.end(detail.replaceAll(provider.key, '[redacted]').replaceAll(routeToken, '[redacted]'))
    return
  }
  await forwardNativeModelResponse(upstream, response, abort)
}
