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
    'x-codex-beta-features'
  ]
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
  }
  return headers
}
