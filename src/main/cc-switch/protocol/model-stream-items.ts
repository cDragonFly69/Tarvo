import {
  ModelProtocolError,
  protocolJsonObject,
  protocolText,
  type JsonObject,
  type ModelProtocol,
  type ModelReasoningReplay,
  type ModelTool,
  type ModelUsage
} from './model-protocol-types'
import { responsesToolIdentity } from './model-tools'

export type ModelPart = {
  kind: 'text' | 'reasoning' | 'tool'
  id: string
  text: string
  callId?: string
  tool?: ModelTool
  rawCustom?: true
  replay?: ModelReasoningReplay
  replayToken?: string
}

export function customToolInput(part: ModelPart): string {
  if (part.rawCustom) {
    return part.text
  }
  const args = protocolJsonObject(part.text)
  if (Object.keys(args).some((key) => key !== 'input')) {
    throw new ModelProtocolError('A custom tool requires only the input string property.', 502)
  }
  return protocolText(args.input)
}

export function validateModelPart(part: ModelPart): void {
  if (part.kind !== 'tool') {
    return
  }
  if (part.tool?.custom) {
    customToolInput(part)
  } else {
    protocolJsonObject(part.text)
  }
}

export function modelPartItem(
  part: ModelPart,
  protocol: ModelProtocol,
  status: string
): JsonObject {
  const done = status !== 'in_progress'
  if (protocol === 'anthropic') {
    if (part.kind === 'tool') {
      return {
        type: 'tool_use',
        id: part.callId,
        name: part.tool?.localName ?? part.tool?.name,
        input: done ? protocolJsonObject(part.text) : {}
      }
    }
    return part.kind === 'reasoning'
      ? {
          type: 'thinking',
          thinking: part.text,
          ...(done && part.replayToken ? { signature: part.replayToken } : {})
        }
      : { type: 'text', text: part.text }
  }
  const base = { id: part.id, status }
  if (part.kind === 'tool') {
    return {
      ...base,
      type: part.tool?.custom ? 'custom_tool_call' : 'function_call',
      call_id: part.callId,
      ...responsesToolIdentity(part.tool!),
      ...(part.tool?.custom
        ? { input: done ? customToolInput(part) : '' }
        : { arguments: part.text })
    }
  }
  return part.kind === 'reasoning'
    ? {
        ...base,
        type: 'reasoning',
        summary: done ? [{ type: 'summary_text', text: part.text }] : []
      }
    : {
        ...base,
        type: 'message',
        role: 'assistant',
        content: done ? [{ type: 'output_text', text: part.text, annotations: [] }] : []
      }
}

export function modelResponseUsage(usage: ModelUsage, protocol: ModelProtocol): JsonObject {
  const { input, output, cached, cacheCreation = 0 } = usage
  return protocol === 'anthropic'
    ? {
        input_tokens: input - cached - cacheCreation,
        output_tokens: output,
        cache_read_input_tokens: cached,
        ...(cacheCreation ? { cache_creation_input_tokens: cacheCreation } : {})
      }
    : {
        input_tokens: input,
        output_tokens: output,
        total_tokens: input + output,
        input_tokens_details: { cached_tokens: cached }
      }
}
