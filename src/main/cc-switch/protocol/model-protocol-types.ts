import type { CcSwitchProtocol } from '../cc-switch-settings'

export type ModelProtocol = CcSwitchProtocol
export type JsonObject = Record<string, unknown>
export type ModelContent =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string; detail?: string } }
export type ModelToolCall = {
  id: string
  name: string
  arguments: string
  custom?: true
  namespace?: string
}
export type ModelReasoningReplay =
  | { protocol: 'anthropic'; thinking: string; signature: string }
  | { protocol: 'responses'; item: JsonObject }
  | { protocol: 'summary'; text: string }
export type ModelReplayResolver = (token: string) => ModelReasoningReplay | undefined
export type ModelReplayRecorder = (token: string, replay: ModelReasoningReplay) => void
export const MODEL_REPLAY_TOKEN_PREFIX = 'tavro_replay_'
export type ModelMessage = {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: ModelContent[]
  calls?: ModelToolCall[]
  callId?: string
  custom?: true
  isError?: boolean
  reasoning?: string
  replay?: ModelReasoningReplay[]
}
export type ModelTool = {
  name: string
  description?: string
  parameters: JsonObject
  custom?: true
  localName?: string
  namespace?: string
  namespaceDescription?: string
  customFormat?: JsonObject
  strict?: boolean
}
export type ModelRequest = {
  model: string
  stream: boolean
  messages: ModelMessage[]
  tools: ModelTool[]
  choice?: 'auto' | 'none' | 'required' | { name: string }
  maxTokens?: number
  temperature?: number
  topP?: number
  stop?: string[]
  parallelTools?: boolean
  effort?: string
}
export type ModelUsage = { input: number; output: number; cached: number; cacheCreation?: number }
export type ModelDelta =
  | { kind: 'text' | 'reasoning'; text: string }
  | { kind: 'replay'; replay: ModelReasoningReplay }
  | {
      kind: 'tool'
      index: number
      id?: string
      name?: string
      namespace?: string
      arguments?: string
      custom?: true
    }
  | { kind: 'usage'; usage: ModelUsage }
  | { kind: 'finish'; reason: 'stop' | 'tool_calls' | 'length' | 'content_filter' }

export class ModelProtocolError extends Error {
  constructor(
    message: string,
    readonly status = 400
  ) {
    super(message)
  }
}

export function protocolObject(value: unknown): JsonObject {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ModelProtocolError('Expected a model protocol object.')
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: The guard excludes null, arrays, and primitives; fields remain unknown.
  return value as JsonObject
}

export function protocolArray(value: unknown): unknown[] {
  if (!Array.isArray(value)) {
    throw new ModelProtocolError('Expected a model protocol array.')
  }
  return value
}

export function protocolText(value: unknown): string {
  if (typeof value !== 'string') {
    throw new ModelProtocolError('Expected model protocol text.')
  }
  return value
}

export function protocolNumber(value: unknown): number | undefined {
  if (value === undefined) {
    return undefined
  }
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new ModelProtocolError('Invalid model protocol number.')
  }
  return value
}

export function plainModelContent(content: readonly ModelContent[]): string {
  return content
    .map((part) => {
      if (part.type !== 'text') {
        throw new ModelProtocolError('This API requires text in this content position.')
      }
      return part.text
    })
    .join('\n')
}

export function protocolIndex(value: unknown): number {
  const number = protocolNumber(value)
  if (number === undefined || !Number.isSafeInteger(number)) {
    throw new ModelProtocolError('Expected a nonnegative integer in the model protocol.')
  }
  return number
}

export function protocolName(value: unknown): string {
  const text = protocolText(value)
  if (
    !text.trim() ||
    text.length > 1024 ||
    [...text].some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)
  ) {
    throw new ModelProtocolError('Invalid model protocol identity.')
  }
  return text
}

export function protocolJsonObject(value: string): JsonObject {
  let parsed: unknown
  try {
    parsed = JSON.parse(value)
  } catch {
    throw new ModelProtocolError('Tool arguments must be a complete JSON object.')
  }
  return protocolObject(parsed)
}
