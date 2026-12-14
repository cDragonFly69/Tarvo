import { createHash } from 'node:crypto'
import type { IncomingHttpHeaders } from 'node:http'
import type { ResolvedCcSwitchProvider } from './cc-switch-provider'
import type { ModelProtocol } from './protocol/model-protocol-types'

const NATIVE_PASSTHROUGH_HEADERS: Readonly<Record<'anthropic' | 'responses', readonly string[]>> = {
  anthropic: ['user-agent', 'anthropic-beta', 'x-app', 'anthropic-version'],
  responses: [
    'user-agent',
    'originator',
    'openai-beta',
    'version',
    'session_id',
    'session-id',
    'thread-id',
    'conversation_id',
    'x-client-request-id',
    'x-responsesapi-include-timing-metrics'
  ]
}

const RESPONSES_PASSTHROUGH_PREFIXES = ['x-codex-', 'x-openai-'] as const

function isResponsesPassthroughHeader(name: string): boolean {
  return RESPONSES_PASSTHROUGH_PREFIXES.some((prefix) => name.startsWith(prefix))
}

export function nativeBridgeProtocol(provider: ResolvedCcSwitchProvider): ModelProtocol {
  return provider.app === 'claude'
    ? 'anthropic'
    : provider.app === 'antigravity'
      ? 'gemini'
      : 'responses'
}

export function bridgeApiEndpoint(provider: ResolvedCcSwitchProvider, model: string): string {
  const base = new URL(provider.baseURL)
  if (provider.protocol === 'gemini') {
    const version = /\/v1(?:alpha|beta)?\/?$/.test(base.pathname) ? '' : '/v1beta'
    return `${provider.baseURL}${version}/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`
  }
  const version = provider.protocol === 'anthropic' || base.pathname === '/' ? '/v1' : ''
  const suffix =
    provider.protocol === 'anthropic'
      ? '/messages'
      : provider.protocol === 'responses'
        ? '/responses'
        : '/chat/completions'
  return `${provider.baseURL}${version}${suffix}`
}

export function buildBridgeUpstreamHeaders(
  provider: ResolvedCcSwitchProvider,
  routeProtocol: ModelProtocol,
  native: boolean,
  requestHeaders: IncomingHttpHeaders
): Record<string, string> {
  const headers: Record<string, string> =
    provider.protocol === 'anthropic'
      ? {
          ...provider.customHeaders,
          ...(provider.bearer
            ? { Authorization: `Bearer ${provider.key}` }
            : { 'x-api-key': provider.key }),
          'anthropic-version': '2023-06-01'
        }
      : provider.protocol === 'gemini'
        ? {
            ...provider.customHeaders,
            'x-goog-api-key': provider.key
          }
        : { ...provider.customHeaders, Authorization: `Bearer ${provider.key}` }
  if (native && (routeProtocol === 'anthropic' || routeProtocol === 'responses')) {
    for (const name of NATIVE_PASSTHROUGH_HEADERS[routeProtocol]) {
      const value = requestHeaders[name]
      if (typeof value === 'string' && value.trim()) {
        headers[name] = value
      }
    }
    if (routeProtocol === 'responses') {
      for (const [name, value] of Object.entries(requestHeaders)) {
        if (isResponsesPassthroughHeader(name) && typeof value === 'string' && value.trim()) {
          headers[name] = value
        }
      }
    }
  }
  return headers
}

// Codex reconnects even after a 403. Without both IDs a new turn must reach the provider.
export function codexBridgeTurnKey(
  headers: IncomingHttpHeaders,
  pathname: string,
  model: string
): string | undefined {
  const metadata = headers['x-codex-turn-metadata']
  if (typeof metadata !== 'string') {
    return undefined
  }
  try {
    const parsed: unknown = JSON.parse(metadata)
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      !('thread_id' in parsed) ||
      !('turn_id' in parsed)
    ) {
      return undefined
    }
    const { thread_id: thread, turn_id: turn } = parsed
    if (typeof thread === 'string' && thread.trim() && typeof turn === 'string' && turn.trim()) {
      return createHash('sha256')
        .update(JSON.stringify([pathname, model, thread, turn]))
        .digest('hex')
    }
  } catch (error) {
    if (!(error instanceof SyntaxError)) {
      throw error
    }
  }
  return undefined
}
