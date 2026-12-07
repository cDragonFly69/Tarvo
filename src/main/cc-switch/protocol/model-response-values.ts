import {
  ModelProtocolError,
  protocolIndex,
  protocolObject,
  protocolText,
  type JsonObject,
  type ModelDelta,
  type ModelProtocol,
  type ModelUsage
} from './model-protocol-types'

export type ModelFinish = Extract<ModelDelta, { kind: 'finish' }>
export const EMPTY_MODEL_USAGE: ModelUsage = { input: 0, output: 0, cached: 0 }

export function readModelUsage(
  row: JsonObject,
  protocol: ModelProtocol,
  previous = EMPTY_MODEL_USAGE
): ModelUsage {
  const count = (value: unknown, current: number): number =>
    value == null ? current : protocolIndex(value)
  const details = row.prompt_tokens_details ?? row.input_tokens_details
  const cached = count(
    protocol === 'anthropic'
      ? row.cache_read_input_tokens
      : details
        ? protocolObject(details).cached_tokens
        : undefined,
    previous.cached
  )
  const creation =
    protocol === 'anthropic'
      ? count(row.cache_creation_input_tokens, previous.cacheCreation ?? 0)
      : 0
  const rawInput =
    previous.input -
    (protocol === 'anthropic' ? previous.cached + (previous.cacheCreation ?? 0) : 0)
  const input =
    count(row.input_tokens ?? row.prompt_tokens, rawInput) +
    (protocol === 'anthropic' ? cached + creation : 0)
  if (cached > input) {
    throw new ModelProtocolError('Cached usage exceeds input usage.', 502)
  }
  return {
    input,
    output: count(row.output_tokens ?? row.completion_tokens, previous.output),
    cached,
    ...(creation ? { cacheCreation: creation } : {})
  }
}

export function modelFinish(value: unknown): ModelFinish {
  if (value === 'tool_calls' || value === 'tool_use') {
    return { kind: 'finish', reason: 'tool_calls' }
  }
  if (['length', 'max_tokens', 'max_output_tokens'].includes(String(value))) {
    return { kind: 'finish', reason: 'length' }
  }
  if (value === 'content_filter') {
    return { kind: 'finish', reason: 'content_filter' }
  }
  if (['stop', 'end_turn', 'stop_sequence', 'completed'].includes(String(value))) {
    return { kind: 'finish', reason: 'stop' }
  }
  throw new ModelProtocolError(`Unsupported completion status ${String(value)}.`, 502)
}

export function responseFinish(row: JsonObject, hasTools: boolean): ModelFinish {
  if (row.status === 'incomplete') {
    return modelFinish(protocolObject(row.incomplete_details).reason)
  }
  if (row.status !== 'completed') {
    return modelFinish(row.status)
  }
  return { kind: 'finish', reason: hasTools ? 'tool_calls' : 'stop' }
}

export function assertModelResponse(row: JsonObject): void {
  if (
    row.error ||
    row.type === 'error' ||
    row.type === 'response.failed' ||
    row.status === 'failed' ||
    row.status === 'cancelled'
  ) {
    const error = row.error ?? (row.response ? protocolObject(row.response).error : undefined)
    throw new ModelProtocolError(
      error ? protocolText(protocolObject(error).message) : 'The model stream failed.',
      502
    )
  }
}

export function assertKnownFields(row: JsonObject, names: readonly string[]): void {
  const unsupported = Object.keys(row).find((name) => row[name] != null && !names.includes(name))
  if (unsupported) {
    throw new ModelProtocolError(`Cannot translate response field ${unsupported}.`, 502)
  }
}
