import { createHash } from 'node:crypto'
import type { IncomingHttpHeaders } from 'node:http'
import type { ResolvedCcSwitchProvider } from './cc-switch-provider'
import type { ModelProtocol } from './protocol/model-protocol-types'

// DSH hardcodes a `deepseek-harness/...` User-Agent that Anthropic gateways like AgentRouter reject with 401 UNAUTHENTICATED.
export const DSH_ANTHROPIC_COMPAT_USER_AGENT = 'claude-cli/2.1.74 (external, cli)'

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
const HOP_BY_HOP_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade'
])

const FORBIDDEN_CUSTOM_HEADERS = new Set([
  'authorization',
  'x-api-key',
  'x-goog-api-key',
  'content-type',
  'accept'
])

function isResponsesPassthroughHeader(name: string): boolean {
  return RESPONSES_PASSTHROUGH_PREFIXES.some((prefix) => name.startsWith(prefix))
}

function isForbiddenUpstreamHeader(name: string): boolean {
  const lower = name.toLowerCase()
  return lower === 'host' || lower === 'content-length' || HOP_BY_HOP_HEADERS.has(lower)
}

function isForbiddenCustomHeader(name: string): boolean {
  return isForbiddenUpstreamHeader(name) || FORBIDDEN_CUSTOM_HEADERS.has(name.toLowerCase())
}

export function isOfficialAnthropicApiHost(baseURL: string): boolean {
  try {
    return new URL(baseURL).hostname.toLowerCase() === 'api.anthropic.com'
  } catch {
    return false
  }
}

export function nativeBridgeProtocol(provider: ResolvedCcSwitchProvider): ModelProtocol {
  if (provider.app === 'claude') {
    return 'anthropic'
  }
  if (provider.app === 'antigravity') {
    return 'gemini'
  }
  if (provider.app === 'dsh') {
    return provider.protocol === 'anthropic'
      ? 'anthropic'
      : provider.protocol === 'gemini'
        ? 'gemini'
        : 'responses'
  }
  return 'responses'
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
  const customHeaders = Object.fromEntries(
    Object.entries(provider.customHeaders ?? {}).filter(([name]) => !isForbiddenCustomHeader(name))
  )
  const customHeaderNames = new Set(Object.keys(customHeaders).map((name) => name.toLowerCase()))
  const dshAnthropicCompat =
    provider.app === 'dsh' &&
    routeProtocol === 'anthropic' &&
    !isOfficialAnthropicApiHost(provider.baseURL)
  const headers: Record<string, string> =
    provider.protocol === 'anthropic'
      ? {
          ...customHeaders,
          ...(provider.bearer
            ? { Authorization: `Bearer ${provider.key}` }
            : { 'x-api-key': provider.key }),
          ...(!customHeaderNames.has('anthropic-version')
            ? { 'anthropic-version': '2023-06-01' }
            : {})
        }
      : provider.protocol === 'gemini'
        ? {
            ...customHeaders,
            'x-goog-api-key': provider.key
          }
        : { ...customHeaders, Authorization: `Bearer ${provider.key}` }
  if (native && (routeProtocol === 'anthropic' || routeProtocol === 'responses')) {
    for (const name of NATIVE_PASSTHROUGH_HEADERS[routeProtocol]) {
      if (
        isForbiddenUpstreamHeader(name) ||
        customHeaderNames.has(name) ||
        (dshAnthropicCompat && name === 'user-agent')
      ) {
        continue
      }
      const value = requestHeaders[name]
      if (typeof value === 'string' && value.trim()) {
        headers[name] = value
      }
    }
    if (routeProtocol === 'responses') {
      for (const [name, value] of Object.entries(requestHeaders)) {
        if (
          isResponsesPassthroughHeader(name) &&
          !isForbiddenUpstreamHeader(name) &&
          !customHeaderNames.has(name.toLowerCase()) &&
          typeof value === 'string' &&
          value.trim()
        ) {
          headers[name] = value
        }
      }
    }
  }
  if (dshAnthropicCompat && !customHeaderNames.has('user-agent')) {
    headers['user-agent'] = DSH_ANTHROPIC_COMPAT_USER_AGENT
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
