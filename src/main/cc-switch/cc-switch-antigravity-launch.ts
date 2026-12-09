import type { CcSwitchRouteBinding } from '../../shared/cc-switch/cc-switch-types'
import { resolveBoundCcSwitchCliRouteOffMain } from './cc-switch-route-worker-client'
import { ccSwitchProtocolEndpoint } from './cc-switch-protocol-bridge'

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
  const api = await ccSwitchProtocolEndpoint(provider)
  return {
    env: {
      GEMINI_API_KEY: api.key,
      GOOGLE_GEMINI_BASE_URL: api.baseURL
    }
  }
}
