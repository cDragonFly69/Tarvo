import { antigravityGatewayAccountId } from '../../shared/cc-switch/cc-switch-subscriptions'
import type { CcSwitchRouteBinding } from '../../shared/cc-switch/cc-switch-types'
import { protectedProxyEndpoint } from '../network/managed/network-desktop'
import { managedProxyEnvironment } from '../network/managed/proxy-environment'
import { ensureAntigravityGatewayEndpoint, withLoopbackNoProxy } from './cc-switch-cliproxy-gateway'
import { resolveBoundCcSwitchCliRouteOffMain } from './cc-switch-route-worker-client'
import { ccSwitchProtocolEndpoint } from './cc-switch-protocol-bridge'

const AUTH_ENV = 'TAVRO_CC_SWITCH_API_KEY'
export const CC_SWITCH_CODEX_PROVIDER_ID = 'tavro_cc_switch'

export async function buildCcSwitchCodexLaunch(
  binding: CcSwitchRouteBinding,
  baseEnv: Record<string, string>,
  configuredArgs: readonly string[]
): Promise<{ env: Record<string, string>; args: string[]; modelProvider: string }> {
  if (
    configuredArgs.some(
      (arg) => arg === '--oss' || arg === '--local-provider' || arg.startsWith('--local-provider=')
    )
  ) {
    throw new Error('Codex local-provider arguments conflict with this CC Switch API route.')
  }
  if (binding.route.app !== 'codex') {
    throw new Error('The selected provider belongs to another CLI.')
  }
  const isAntigravityGateway = Boolean(antigravityGatewayAccountId(binding.route.providerId))
  const provider = isAntigravityGateway ? null : await resolveBoundCcSwitchCliRouteOffMain(binding)
  if (provider && provider.app !== 'codex') {
    throw new Error('The selected provider belongs to another CLI.')
  }
  const gateway = isAntigravityGateway ? await ensureAntigravityGatewayEndpoint(binding) : undefined
  const api = gateway
    ? { baseURL: gateway.baseURL, key: gateway.apiKey }
    : provider?.authentication === 'api'
      ? await ccSwitchProtocolEndpoint(provider)
      : undefined
  const isOfficial = !isAntigravityGateway && provider?.authentication === 'official'
  const model = gateway ? gateway.routedModel : provider!.model
  const disableWebSearch =
    isAntigravityGateway ||
    (provider?.authentication === 'api' && provider.protocol !== 'responses')
  const args = [
    '-c',
    `model_provider=${JSON.stringify(isOfficial ? 'openai' : CC_SWITCH_CODEX_PROVIDER_ID)}`,
    ...(isOfficial
      ? ['-c', 'forced_login_method="chatgpt"']
      : [
          '-c',
          `model_providers.${CC_SWITCH_CODEX_PROVIDER_ID}={ name="CC Switch", base_url=${JSON.stringify(api!.baseURL)}, wire_api="responses", env_key="${AUTH_ENV}", requires_openai_auth=false }`
        ]),
    '-c',
    `model=${JSON.stringify(model)}`,
    ...(disableWebSearch ? ['-c', 'web_search="disabled"'] : [])
  ]
  if (binding.route.effort) {
    args.push('-c', `model_reasoning_effort=${JSON.stringify(binding.route.effort)}`)
  }
  const env = Object.fromEntries(
    Object.entries(baseEnv).filter(
      ([name]) => ![AUTH_ENV, 'OPENAI_API_KEY', 'OPENAI_BASE_URL'].includes(name.toUpperCase())
    )
  )
  const endpoint = protectedProxyEndpoint('executor')
  const finalEnv = {
    ...(endpoint ? managedProxyEnvironment(env, endpoint) : env),
    ...(api ? { [AUTH_ENV]: api.key } : {})
  }
  return {
    env: isAntigravityGateway ? withLoopbackNoProxy(finalEnv) : finalEnv,
    args,
    modelProvider: isOfficial ? 'openai' : CC_SWITCH_CODEX_PROVIDER_ID
  }
}
