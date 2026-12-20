import type { CcSwitchRouteBinding } from '../../shared/cc-switch/cc-switch-types'
import { resolveBoundCcSwitchCliRouteOffMain } from './cc-switch-route-worker-client'
import { ccSwitchProtocolEndpoint } from './cc-switch-protocol-bridge'
import type { ResolvedCcSwitchProvider } from './cc-switch-provider-types'

const NATIVE_AGY_GATEWAY_ORIGINS = new Set(['https://agentrouter.org', 'https://ps.air-outer.com'])

export function nativeAgyGatewayBaseURL(
  provider: Pick<ResolvedCcSwitchProvider, 'baseURL' | 'bearer' | 'customHeaders'>
): string | undefined {
  if (provider.bearer || Object.keys(provider.customHeaders ?? {}).length > 0) {
    return undefined
  }
  const url = URL.parse(provider.baseURL)
  if (url && NATIVE_AGY_GATEWAY_ORIGINS.has(url.origin) && url.href === `${url.origin}/`) {
    return url.origin
  }
  return undefined
}

export async function buildCcSwitchAntigravityLaunch(
  binding: CcSwitchRouteBinding
): Promise<{ env: Record<string, string> }> {
  const provider = await resolveBoundCcSwitchCliRouteOffMain(binding)
  if (provider.app !== 'antigravity') {
    throw new Error('The selected provider belongs to another CLI.')
  }
  if (provider.authentication !== 'api') {
    throw new Error('Antigravity subscriptions use native Antigravity accounts.')
  }
  if (provider.protocol !== 'gemini') {
    throw new Error('Antigravity only supports Gemini API providers from CC Switch.')
  }
  const directBaseURL = nativeAgyGatewayBaseURL(provider)
  // Let the real client identify itself where the gateway supports native agy.
  const api = directBaseURL
    ? { key: provider.key, baseURL: directBaseURL }
    : await ccSwitchProtocolEndpoint(provider)
  return {
    env: {
      GEMINI_API_KEY: api.key,
      GOOGLE_GEMINI_BASE_URL: api.baseURL
    }
  }
}
