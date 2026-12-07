// Adapted from CLIProxyAPI non-streaming response mappings at ce07d189 (MIT).
import {
  ModelProtocolError,
  protocolArray,
  protocolJsonObject,
  protocolName,
  protocolObject,
  protocolText,
  type JsonObject,
  type ModelDelta,
  type ModelProtocol
} from './model-protocol-types'
import {
  assertModelResponse,
  modelFinish,
  readModelUsage,
  responseFinish
} from './model-response-values'
import { readGeminiResponse } from './model-gemini-stream'

export function responseItemDeltas(item: JsonObject, index: number): ModelDelta[] {
  if (item.type === 'function_call' || item.type === 'custom_tool_call') {
    const custom = item.type === 'custom_tool_call'
    const args = protocolText(custom ? item.input : item.arguments)
    if (!custom) {
      protocolJsonObject(args)
    }
    return [
      {
        kind: 'tool',
        index,
        id: protocolName(item.call_id),
        name: protocolName(item.name),
        arguments: args,
        ...(item.namespace ? { namespace: protocolName(item.namespace) } : {}),
        ...(custom ? { custom: true } : {})
      }
    ]
  }
  if (item.type === 'reasoning') {
    const summary: ModelDelta[] = protocolArray(item.summary ?? []).map((raw) => {
      const part = protocolObject(raw)
      if (part.type !== 'summary_text') {
        throw new ModelProtocolError('Unsupported reasoning summary.', 502)
      }
      return { kind: 'reasoning', text: protocolText(part.text) }
    })
    if (item.encrypted_content != null && protocolText(item.encrypted_content)) {
      summary.push({ kind: 'replay', replay: { protocol: 'responses', item } })
    }
    return summary
  }
  if (item.type !== 'message' || item.role !== 'assistant') {
    throw new ModelProtocolError(`Cannot translate response item ${String(item.type)}.`, 502)
  }
  return protocolArray(item.content).map((raw) => {
    const part = protocolObject(raw)
    if (part.type === 'refusal') {
      throw new ModelProtocolError('The model provider refused this response.', 422)
    }
    if (
      part.type !== 'output_text' ||
      (Array.isArray(part.annotations) && part.annotations.length)
    ) {
      throw new ModelProtocolError(`Cannot translate response content ${String(part.type)}.`, 502)
    }
    return { kind: 'text', text: protocolText(part.text) }
  })
}

export function readFullModelResponse(raw: unknown, protocol: ModelProtocol): ModelDelta[] {
  const row = protocolObject(raw)
  assertModelResponse(row)
  if (protocol === 'gemini') {
    return readGeminiResponse(row)
  }
  const deltas: ModelDelta[] = []
  let stop: ModelDelta
  if (protocol === 'chat-completions') {
    const choices = protocolArray(row.choices)
    if (choices.length !== 1) {
      throw new ModelProtocolError('Expected exactly one model response choice.', 502)
    }
    const choice = protocolObject(choices[0])
    const message = protocolObject(choice.message)
    if (message.refusal) {
      throw new ModelProtocolError('The model provider refused this response.', 422)
    }
    if (message.content != null) {
      deltas.push({ kind: 'text', text: protocolText(message.content) })
    }
    if (message.reasoning_content != null) {
      deltas.push({ kind: 'reasoning', text: protocolText(message.reasoning_content) })
    }
    if (message.audio || message.function_call) {
      throw new ModelProtocolError('Unsupported model response content.', 502)
    }
    for (const [index, rawTool] of protocolArray(message.tool_calls ?? []).entries()) {
      const call = protocolObject(rawTool)
      if (call.type !== 'function') {
        throw new ModelProtocolError('Unsupported tool response type.', 502)
      }
      const fn = protocolObject(call.function)
      const args = protocolText(fn.arguments)
      protocolJsonObject(args)
      deltas.push({
        kind: 'tool',
        index,
        id: protocolName(call.id),
        name: protocolName(fn.name),
        arguments: args
      })
    }
    stop = modelFinish(choice.finish_reason)
  } else if (protocol === 'responses') {
    for (const [index, item] of protocolArray(row.output).entries()) {
      deltas.push(...responseItemDeltas(protocolObject(item), index))
    }
    stop = responseFinish(
      row,
      deltas.some((delta) => delta.kind === 'tool')
    )
  } else {
    for (const [index, value] of protocolArray(row.content).entries()) {
      const item = protocolObject(value)
      if (item.type === 'text' || item.type === 'thinking') {
        deltas.push({
          kind: item.type === 'text' ? 'text' : 'reasoning',
          text: protocolText(item.text ?? item.thinking)
        })
        if (item.type === 'thinking' && item.signature != null && protocolText(item.signature)) {
          deltas.push({
            kind: 'replay',
            replay: {
              protocol: 'anthropic',
              thinking: protocolText(item.thinking),
              signature: protocolText(item.signature)
            }
          })
        }
      } else if (item.type === 'tool_use') {
        deltas.push({
          kind: 'tool',
          index,
          id: protocolName(item.id),
          name: protocolName(item.name),
          arguments: JSON.stringify(protocolObject(item.input))
        })
      } else {
        throw new ModelProtocolError(`Cannot translate response content ${String(item.type)}.`, 502)
      }
    }
    stop = modelFinish(row.stop_reason)
  }
  if (row.usage != null) {
    deltas.push({ kind: 'usage', usage: readModelUsage(protocolObject(row.usage), protocol) })
  }
  deltas.push(stop)
  return deltas
}
