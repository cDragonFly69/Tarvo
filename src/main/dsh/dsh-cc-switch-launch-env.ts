import type { CcSwitchRouteBinding } from '../../shared/cc-switch/cc-switch-types'
import { parseDshModelId } from '../../shared/agent-session/options/dsh-model-id'
import {
  isSafeDshApiKeyEnv,
  TAVRO_DSH_CC_SWITCH_API_KEY_ENV
} from '../cc-switch/cc-switch-dsh-api-key-env'
import type { CcSwitchProtocol } from '../cc-switch/cc-switch-settings'
import type { ResolvedCcSwitchProvider } from '../cc-switch/cc-switch-provider-types'
import { ccSwitchProtocolEndpoint } from '../cc-switch/cc-switch-protocol-bridge'
import { isOfficialAnthropicApiHost } from '../cc-switch/cc-switch-protocol-headers'
import { resolveBoundCcSwitchCliRouteOffMain } from '../cc-switch/cc-switch-route-worker-client'

export { TAVRO_DSH_CC_SWITCH_API_KEY_ENV }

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
  usesLoopbackBridge?: boolean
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
  routeModel: string,
  bridgeBaseURL?: string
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
  const baseURL = bridgeBaseURL ?? (!resolved.dshBuiltinEndpoint ? resolved.baseURL : undefined)
  const providerConfig: Record<string, unknown> = {
    api: dshPiAiApi(resolved.protocol),
    displayName: resolved.name,
    ...(baseURL ? { baseURL } : {}),
    ...(!bridgeBaseURL && resolved.customHeaders ? { headers: resolved.customHeaders } : {}),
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
  resolve: typeof resolveBoundCcSwitchCliRouteOffMain = resolveBoundCcSwitchCliRouteOffMain,
  bridgeEndpoint: typeof ccSwitchProtocolEndpoint = ccSwitchProtocolEndpoint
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
  const directPatch = buildDshProviderPatch(resolved, binding.route.model)
  if (!directPatch) {
    return { env: { [resolved.apiKeyEnv]: resolved.key }, apiKeyEnv: resolved.apiKeyEnv }
  }
  // Route non-builtin Anthropic providers through Tavro's local bridge so upstream gateways receive a compatible User-Agent and custom headers.
  const useBridge =
    resolved.protocol === 'anthropic' &&
    !resolved.dshBuiltinEndpoint &&
    !isOfficialAnthropicApiHost(resolved.baseURL)
  const bridged = useBridge ? await bridgeEndpoint(resolved) : undefined
  const providerPatch = bridged
    ? buildDshProviderPatch(resolved, binding.route.model, bridged.baseURL)
    : directPatch
  const childKey = bridged ? bridged.key : resolved.key
  const env: Record<string, string> = {
    [resolved.apiKeyEnv]: childKey,
    [TAVRO_DSH_CC_SWITCH_API_KEY_ENV]: childKey
  }
  const extraShieldEnvKeys =
    resolved.apiKeyEnv === TAVRO_DSH_CC_SWITCH_API_KEY_ENV
      ? [resolved.apiKeyEnv]
      : [resolved.apiKeyEnv, TAVRO_DSH_CC_SWITCH_API_KEY_ENV]
  return {
    env,
    apiKeyEnv: resolved.apiKeyEnv,
    extraShieldEnvKeys,
    ...(providerPatch ? { providerPatch } : {}),
    ...(bridged ? { usesLoopbackBridge: true } : {})
  }
}
