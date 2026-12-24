import type { CcSwitchApp } from '../../shared/cc-switch/cc-switch-types'
import type { CcSwitchProtocol } from './cc-switch-settings'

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
