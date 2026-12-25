import type { CcSwitchRouteBinding } from '../../shared/cc-switch/cc-switch-types'
import { parseDshModelId } from '../../shared/agent-session/options/dsh-model-id'
import { isSafeDshApiKeyEnv } from '../cc-switch/cc-switch-dsh-api-key-env'
import type { CcSwitchProtocol } from '../cc-switch/cc-switch-settings'
import type { ResolvedCcSwitchProvider } from '../cc-switch/cc-switch-provider-types'
import { resolveBoundCcSwitchCliRouteOffMain } from '../cc-switch/cc-switch-route-worker-client'

/** Tavro-owned env var that never collides with `~/.dsh/.credentials.yaml` `refs`. */
export const TAVRO_DSH_CC_SWITCH_API_KEY_ENV = 'TAVRO_DSH_CC_SWITCH_API_KEY'

export type DshCcSwitchProviderPatch = readonly [
  {
    id: 'llm-pi-ai'
    config: {
      providers: Record<string, Record<string, unknown>>
    }
  }
]

export type DshCcSwitchLaunchEnv = {
  env: Record<string, string>
  apiKeyEnv?: string
  extraShieldEnvKeys?: readonly string[]
  providerPatch?: DshCcSwitchProviderPatch
}

function dshPiAiApi(protocol: CcSwitchProtocol): string {
  switch (protocol) {
    case 'anthropic':
      return 'anthropic-messages'
    case 'responses':
      return 'openai-responses'
    case 'gemini':
      return 'google-gemini'
    case 'chat-completions':
    default:
      return 'openai-completions'
  }
}

function buildDshProviderPatch(
  resolved: ResolvedCcSwitchProvider,
  routeModel: string
): DshCcSwitchProviderPatch | undefined {
  const sourceId = resolved.dshSourceId
  if (!sourceId) {
    return undefined
  }
  const models = [...(resolved.dshProviderPatchModels ?? [])]
  const parsedRoute = parseDshModelId(routeModel)
  const bareModel = parsedRoute?.provider === sourceId ? parsedRoute.model : undefined
  if (bareModel && !models.some((entry) => entry.id === bareModel)) {
    models.push({ id: bareModel, name: bareModel })
  }
  if (models.length === 0) {
    return undefined
  }
  const providerConfig: Record<string, unknown> = {
    api: dshPiAiApi(resolved.protocol),
    displayName: resolved.name,
    ...(!resolved.dshBuiltinEndpoint ? { baseURL: resolved.baseURL } : {}),
    ...(resolved.customHeaders ? { headers: resolved.customHeaders } : {}),
    apiKeyEnv: TAVRO_DSH_CC_SWITCH_API_KEY_ENV,
    models
  }
  return [
    {
      id: 'llm-pi-ai',
      config: {
        providers: {
          [sourceId]: providerConfig
        }
      }
    }
  ]
}

/** Inject the selected DeepSeek provider key and optional ephemeral `llm-pi-ai` patch. */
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
  const providerPatch = buildDshProviderPatch(resolved, binding.route.model)
  if (!providerPatch) {
    return { env: { [resolved.apiKeyEnv]: resolved.key }, apiKeyEnv: resolved.apiKeyEnv }
  }
  const env: Record<string, string> = {
    [resolved.apiKeyEnv]: resolved.key,
    [TAVRO_DSH_CC_SWITCH_API_KEY_ENV]: resolved.key
  }
  const extraShieldEnvKeys =
    resolved.apiKeyEnv === TAVRO_DSH_CC_SWITCH_API_KEY_ENV
      ? [resolved.apiKeyEnv]
      : [resolved.apiKeyEnv, TAVRO_DSH_CC_SWITCH_API_KEY_ENV]
  return {
    env,
    apiKeyEnv: resolved.apiKeyEnv,
    extraShieldEnvKeys,
    providerPatch
  }
}
