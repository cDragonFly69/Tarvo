import type { AgentSessionModelOption } from '../../shared/agent-session/options/model-catalog/agent-session-model-option'
import type { CcSwitchModel } from '../../shared/cc-switch/cc-switch-types'
import {
  ModelProtocolError,
  type JsonObject,
  type ModelDelta,
  type ModelProtocol
} from '../cc-switch/protocol/model-protocol-types'
import {
  callRustQuotaCatalog,
  type RustQuotaCatalogClientOptions
} from './rust-quota-catalog-process'

export type { RustQuotaCatalogClientOptions }

const PROTOCOL_STATUS_PREFIX = /^\[protocol_status:(\d{3})\]\s*/

function rethrowProtocolError(error: unknown): never {
  if (error instanceof Error) {
    const match = PROTOCOL_STATUS_PREFIX.exec(error.message)
    if (match) {
      const status = Number.parseInt(match[1]!, 10)
      const message = error.message.slice(match[0].length)
      throw new ModelProtocolError(message, status)
    }
  }
  throw error
}

export type ProviderModelIdInput = {
  provider: string
  modelId: string
  resolvedModel?: string | null
  effort?: string | null
  officialDeepseekAnthropic?: boolean
}

export type NormalizedProviderModelId = {
  provider: string
  rawId: string
  canonicalId: string
  bareId: string
  providerPrefix?: string
  familyId?: string
  inferredEffort?: string
  rateModel?: string
  launchModelId: string
  defaultEfforts?: string[]
}

export type ServiceTierChoiceInput = {
  value: string
  label: string
  description?: string
}

export type ProviderRequestParamsInput = {
  provider: string
  modelId: string
  effort?: string | null
  supportedEfforts?: readonly string[] | null
  serviceTier?: string | null
  fastMode?: boolean | null
  modelServiceTiers?: readonly ServiceTierChoiceInput[] | null
  listedServiceTiers?: readonly string[] | null
  reportedServiceTier?: string | null
  supportsFastMode?: boolean | null
  maxTokens?: number | null
  temperature?: number | null
  topP?: number | null
  stop?: readonly string[] | null
  officialDeepseekAnthropic?: boolean
}

export type NormalizedProviderRequestParams = {
  provider: string
  modelId: string
  launchModelId: string
  effort?: string
  effortValid: boolean
  effortAdjusted: boolean
  serviceTier?: string
  serviceTierAdjusted: boolean
  fastMode?: boolean
  fastServiceTier?: string
  supportsFastMode?: boolean
  maxTokens?: number
  temperature?: number
  topP?: number
  stop?: string[]
}

export type DecodeResponseFrameInput = {
  protocol: ModelProtocol | string
  payload?: unknown
  payloadJson?: string
}

export type DecodedResponseFrame = {
  protocol: ModelProtocol
  deltas: ModelDelta[]
}

export type EncodeResponseFrameInput = {
  protocol: ModelProtocol | string
  model: string
  responseId?: string
  deltas: readonly ModelDelta[]
}

export type EncodedResponseFrame = {
  protocol: ModelProtocol
  payload: JsonObject
}

export type CodexModelPageOutput = {
  models: AgentSessionModelOption[]
  nextCursor: string | null
  complete: boolean
}

export type CcSwitchModelPageOutput = {
  models: CcSwitchModel[]
  hasMore: boolean
  nextCursor?: string
}

export async function normalizeProviderModelIdViaRust(
  input: ProviderModelIdInput,
  options?: RustQuotaCatalogClientOptions
): Promise<NormalizedProviderModelId> {
  try {
    return await callRustQuotaCatalog<NormalizedProviderModelId>(
      'normalizeProviderModelId',
      { input },
      options
    )
  } catch (error) {
    rethrowProtocolError(error)
  }
}

export async function normalizeProviderRequestParamsViaRust(
  input: ProviderRequestParamsInput,
  options?: RustQuotaCatalogClientOptions
): Promise<NormalizedProviderRequestParams> {
  try {
    return await callRustQuotaCatalog<NormalizedProviderRequestParams>(
      'normalizeProviderRequestParams',
      { input },
      options
    )
  } catch (error) {
    rethrowProtocolError(error)
  }
}

export async function decodeProviderResponseFrameViaRust(
  input: DecodeResponseFrameInput,
  options?: RustQuotaCatalogClientOptions
): Promise<DecodedResponseFrame> {
  try {
    return await callRustQuotaCatalog<DecodedResponseFrame>(
      'decodeProviderResponseFrame',
      { input },
      options
    )
  } catch (error) {
    rethrowProtocolError(error)
  }
}

export async function encodeProviderResponseFrameViaRust(
  input: EncodeResponseFrameInput,
  options?: RustQuotaCatalogClientOptions
): Promise<EncodedResponseFrame> {
  try {
    return await callRustQuotaCatalog<EncodedResponseFrame>(
      'encodeProviderResponseFrame',
      { input },
      options
    )
  } catch (error) {
    rethrowProtocolError(error)
  }
}

export async function parseCodexModelCatalogPageViaRust(
  response: unknown,
  options?: RustQuotaCatalogClientOptions
): Promise<CodexModelPageOutput> {
  try {
    return await callRustQuotaCatalog<CodexModelPageOutput>(
      'parseCodexModelCatalogPage',
      { input: { response } },
      options
    )
  } catch (error) {
    rethrowProtocolError(error)
  }
}

export async function parseCcSwitchModelCatalogPageViaRust(
  input: {
    protocol: ModelProtocol | string
    payload: unknown
    officialDeepseekAnthropic?: boolean
  },
  options?: RustQuotaCatalogClientOptions
): Promise<CcSwitchModelPageOutput> {
  try {
    return await callRustQuotaCatalog<CcSwitchModelPageOutput>(
      'parseCcSwitchModelCatalogPage',
      { input },
      options
    )
  } catch (error) {
    rethrowProtocolError(error)
  }
}
