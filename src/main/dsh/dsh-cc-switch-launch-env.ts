import type { CcSwitchRouteBinding } from '../../shared/cc-switch/cc-switch-types'
import { resolveCcSwitchProvider } from '../cc-switch/cc-switch-provider'

const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/

/** Inject the selected DeepSeek provider key. The address stays in the DeepSeek profile. */
export async function dshCcSwitchLaunchEnv(
  binding: CcSwitchRouteBinding
): Promise<Record<string, string>> {
  if (binding.route.app !== 'dsh') {
    return {}
  }
  const resolved = resolveCcSwitchProvider(binding.route)
  if (resolved.endpointIdentity !== binding.endpointIdentity) {
    throw new Error('The selected DeepSeek provider changed. Choose it again.')
  }
  const name = resolved.apiKeyEnv
  if (!name || !ENV_NAME.test(name)) {
    throw new Error('This DeepSeek provider does not name a usable key variable.')
  }
  return { [name]: resolved.key }
}
