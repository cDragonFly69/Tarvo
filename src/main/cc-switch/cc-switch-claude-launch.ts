import { antigravityGatewayAccountId } from '../../shared/cc-switch/cc-switch-subscriptions'
import type { CcSwitchRouteBinding } from '../../shared/cc-switch/cc-switch-types'
import { auditClaudeLaunchSettings } from '../network/managed/claude-network-environment'
import { ensureAntigravityGatewayEndpoint, withLoopbackNoProxy } from './cc-switch-cliproxy-gateway'
import { resolveBoundCcSwitchCliRouteOffMain } from './cc-switch-route-worker-client'
import { CC_SWITCH_CLAUDE_MODEL_ENV } from './cc-switch-settings'
import { ccSwitchProtocolEndpoint } from './cc-switch-protocol-bridge'

export const CLAUDE_ROUTE_ENV = new Set([
  'ANTHROPIC_API_KEY',
  'ANTHROPIC_AUTH_TOKEN',
  'ANTHROPIC_BASE_URL',
  'ANTHROPIC_CUSTOM_HEADERS',
  'ANTHROPIC_SMALL_FAST_MODEL',
  ...CC_SWITCH_CLAUDE_MODEL_ENV,
  'CLAUDE_CONFIG_DIR',
  'CLAUDE_CODE_OAUTH_TOKEN',
  'CLAUDE_CODE_OAUTH_TOKEN_FILE_DESCRIPTOR',
  'CLAUDE_CODE_API_KEY_FILE_DESCRIPTOR',
  'CLAUDE_CODE_USE_BEDROCK',
  'CLAUDE_CODE_USE_VERTEX',
  'CLAUDE_CODE_USE_FOUNDRY',
  'AWS_BEARER_TOKEN_BEDROCK',
  'CLAUDE_CODE_EFFORT_LEVEL'
])

export async function withCcSwitchClaudeLaunch(
  env: Record<string, string>,
  binding: CcSwitchRouteBinding,
  launch: Parameters<typeof auditClaudeLaunchSettings>[1]
): Promise<Record<string, string>> {
  if (binding.route.app !== 'claude') {
    throw new Error('The selected provider belongs to another CLI.')
  }
  const isAntigravityGateway = Boolean(antigravityGatewayAccountId(binding.route.providerId))
  const provider = isAntigravityGateway ? null : await resolveBoundCcSwitchCliRouteOffMain(binding)
  if (provider && provider.app !== 'claude') {
    throw new Error('The selected provider belongs to another CLI.')
  }
  await auditClaudeLaunchSettings(env, launch, (settings, configuredEnv, source) => {
    if (
      source === 'managed' &&
      (settings.apiKeyHelper ||
        settings.forceLoginMethod ||
        Object.keys(configuredEnv).some((key) => CLAUDE_ROUTE_ENV.has(key.toUpperCase())))
    ) {
      throw new Error(
        'Managed Claude settings override this API route or its model. Ask your administrator to allow the selected provider.'
      )
    }
  })
  const clean = Object.fromEntries(
    Object.entries(env).filter(
      ([key]) =>
        key.toUpperCase() === 'CLAUDE_CONFIG_DIR' || !CLAUDE_ROUTE_ENV.has(key.toUpperCase())
    )
  )
  const cleared = Object.fromEntries(
    [...CLAUDE_ROUTE_ENV].filter((key) => key !== 'CLAUDE_CONFIG_DIR').map((key) => [key, ''])
  )
  if (isAntigravityGateway) {
    const gateway = await ensureAntigravityGatewayEndpoint(binding)
    return withLoopbackNoProxy({
      ...clean,
      ...cleared,
      ...Object.fromEntries(CC_SWITCH_CLAUDE_MODEL_ENV.map((key) => [key, gateway.routedModel])),
      ANTHROPIC_SMALL_FAST_MODEL: gateway.routedModel,
      ANTHROPIC_BASE_URL: gateway.baseURL,
      ANTHROPIC_API_KEY: gateway.apiKey,
      ...(binding.route.effort ? { CLAUDE_CODE_EFFORT_LEVEL: binding.route.effort } : {})
    })
  }
  if (provider!.authentication === 'official') {
    return {
      ...clean,
      ...cleared,
      ...provider!.claudeModelEnvironment,
      ANTHROPIC_MODEL: provider!.model,
      ...(binding.route.effort ? { CLAUDE_CODE_EFFORT_LEVEL: binding.route.effort } : {})
    }
  }
  const endpoint = await ccSwitchProtocolEndpoint(provider!)
  return {
    ...clean,
    ...cleared,
    ...Object.fromEntries(CC_SWITCH_CLAUDE_MODEL_ENV.map((key) => [key, provider!.model])),
    ANTHROPIC_SMALL_FAST_MODEL: provider!.model,
    ANTHROPIC_BASE_URL: endpoint.baseURL,
    ANTHROPIC_API_KEY: endpoint.key,
    ...(binding.route.effort ? { CLAUDE_CODE_EFFORT_LEVEL: binding.route.effort } : {})
  }
}
