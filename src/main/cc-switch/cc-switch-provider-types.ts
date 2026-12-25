import type { CcSwitchApp } from '../../shared/cc-switch/cc-switch-types'
import type { CcSwitchProtocol } from './cc-switch-settings'

export type DshProviderPatchModel = {
  id: string
  name: string
  contextWindow?: number
  maxTokens?: number
  input?: string[]
  reasoningEfforts?: Record<string, string | null>
}

export type ResolvedCcSwitchProvider = {
  authentication: 'api'
  app: CcSwitchApp
  providerId: string
  name: string
  baseURL: string
  model: string
  protocol: CcSwitchProtocol
  key: string
  bearer: boolean
  customHeaders?: Record<string, string>
  identity: string
  endpointIdentity: string
  reasoningLevels: string[]
  /** DeepSeek Harness env var that receives the key at launch. Never sent to the renderer. */
  apiKeyEnv?: string
  /** DeepSeek Harness `llm-pi-ai` provider key (e.g. `kernex`, `nb-ds`). Never sent to the renderer. */
  dshSourceId?: string
  /** Whether the DeepSeek Harness provider uses the built-in endpoint rather than a custom baseURL. */
  dshBuiltinEndpoint?: boolean
  /** Sanitized `llm-pi-ai` model descriptors for ephemeral `--patch` overlay. Never sent to the renderer. */
  dshProviderPatchModels?: readonly DshProviderPatchModel[]
  claudeModelEnvironment?: Record<string, string>
}

export type ResolvedCcSwitchOfficialProvider = Pick<
  ResolvedCcSwitchProvider,
  | 'app'
  | 'providerId'
  | 'name'
  | 'model'
  | 'identity'
  | 'endpointIdentity'
  | 'reasoningLevels'
  | 'claudeModelEnvironment'
> & { authentication: 'official' }

export type ResolvedCcSwitchCliProvider =
  | ResolvedCcSwitchProvider
  | ResolvedCcSwitchOfficialProvider
