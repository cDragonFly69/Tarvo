import type { CcSwitchRouteBinding } from '../../shared/cc-switch/cc-switch-types'
import { isSafeDshApiKeyEnv } from '../cc-switch/cc-switch-dsh-api-key-env'
import { resolveBoundCcSwitchCliRouteOffMain } from '../cc-switch/cc-switch-route-worker-client'

export type DshCcSwitchLaunchEnv = {
  env: Record<string, string>
  apiKeyEnv?: string
}

/** Inject the selected DeepSeek provider key. The address stays in the DeepSeek profile. */
export async function dshCcSwitchLaunchEnv(
  binding: CcSwitchRouteBinding,
  resolve: typeof resolveBoundCcSwitchCliRouteOffMain = resolveBoundCcSwitchCliRouteOffMain
): Promise<DshCcSwitchLaunchEnv> {
  if (binding.route.app !== 'dsh') {
    return { env: {} }
  }
  const resolved = await resolve(binding)
  if (resolved.endpointIdentity !== binding.endpointIdentity) {
    throw new Error('The selected DeepSeek provider changed. Choose it again.')
  }
  if (resolved.authentication !== 'api' || !isSafeDshApiKeyEnv(resolved.apiKeyEnv)) {
    throw new Error('This DeepSeek provider does not name a usable key variable.')
  }
  return { env: { [resolved.apiKeyEnv]: resolved.key }, apiKeyEnv: resolved.apiKeyEnv }
}
