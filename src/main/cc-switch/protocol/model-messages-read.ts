// Adapted from CLIProxyAPI Messages/Responses history mapping at ce07d189 (MIT).
import { readModelContent } from './model-content'
import { modelToolName } from './model-tools'
import { resolveModelReplay } from './model-reasoning-replay'
import {
  ModelProtocolError,
  protocolArray,
  protocolJsonObject,
  protocolName,
  protocolObject,
  protocolText,
  type JsonObject,
  type ModelMessage,
  type ModelProtocol,
  type ModelReplayResolver,
  type ModelTool,
  type ModelToolCall
} from './model-protocol-types'

function responseCall(row: JsonObject, tools: readonly ModelTool[]): ModelToolCall {
  const custom = row.type === 'custom_tool_call'
  const args = custom
    ? JSON.stringify({ input: protocolText(row.input) })
    : protocolText(row.arguments)
  protocolJsonObject(args)
  return {
    id: protocolName(row.call_id),
    name: modelToolName(tools, row.name, row.namespace),
    arguments: args,
    ...(custom ? { custom: true } : {}),
    ...(row.namespace ? { namespace: protocolName(row.namespace) } : {})
  }
}

function appendAssistant(output: ModelMessage[], addition: Partial<ModelMessage>): void {
  const previous = output.at(-1)
  if (previous?.role === 'assistant') {
    output[output.length - 1] = {
      ...previous,
      content: [...previous.content, ...(addition.content ?? [])],
      ...(addition.calls ? { calls: [...(previous.calls ?? []), ...addition.calls] } : {}),
      ...(addition.reasoning
        ? { reasoning: [previous.reasoning, addition.reasoning].filter(Boolean).join('\n') }
        : {}),
      ...(addition.replay ? { replay: [...(previous.replay ?? []), ...addition.replay] } : {})
    }
  } else {
    output.push({ role: 'assistant', content: [], ...addition })
  }
}

function anthropicMessage(
  row: JsonObject,
  tools: readonly ModelTool[],
  resolver?: ModelReplayResolver
): ModelMessage[] {
  if (row.role === 'system' || row.role === 'developer') {
    return [{ role: 'system', content: readModelContent(row.content, 'anthropic') }]
  }
  if (row.role !== 'assistant' && row.role !== 'user') {
    throw new ModelProtocolError(
      `Invalid Messages role: ${typeof row.role === 'string' ? row.role.slice(0, 80) : typeof row.role}.`
    )
  }
  if (typeof row.content === 'string') {
    return [{ role: row.role, content: readModelContent(row.content, 'anthropic') }]
  }
  const output: ModelMessage[] = []
  const role = row.role
  let current: ModelMessage = { role, content: [] }
  const flush = (): void => {
    if (
      current.content.length ||
      current.calls?.length ||
      current.reasoning ||
      current.replay?.length
    ) {
      output.push(current)
    }
    current = { role, content: [] }
  }
  for (const part of protocolArray(row.content).map(protocolObject)) {
    if (part.type === 'tool_use') {
      if (row.role !== 'assistant') {
        throw new ModelProtocolError('Only assistants can issue tool calls.')
      }
      const call = {
        id: protocolName(part.id),
        name: modelToolName(tools, part.name),
        arguments: JSON.stringify(protocolObject(part.input))
      }
      current.calls = [...(current.calls ?? []), call]
    } else if (part.type === 'tool_result') {
      if (row.role !== 'user') {
        throw new ModelProtocolError('Tool results must use the user role.')
      }
      if (part.is_error !== undefined && typeof part.is_error !== 'boolean') {
        throw new ModelProtocolError('Invalid tool result error flag.')
      }
      flush()
      output.push({
        role: 'tool',
        callId: protocolName(part.tool_use_id),
        content: readModelContent(part.content, 'anthropic'),
        ...(part.is_error === true ? { isError: true } : {})
      })
    } else if (part.type === 'thinking') {
      if (row.role !== 'assistant') {
        throw new ModelProtocolError('Only assistants can provide reasoning.')
      }
      // Reasoning text is replayed as text state, never as an invented provider signature.
      current.reasoning = [current.reasoning, protocolText(part.thinking)]
        .filter(Boolean)
        .join('\n')
      const replay = resolveModelReplay(part.signature, resolver)
      if (replay) {
        current.replay = [...(current.replay ?? []), replay]
      }
    } else {
      current.content.push(...readModelContent([part], 'anthropic'))
    }
  }
  flush()
  return output
}

export function readModelMessages(
  body: JsonObject,
  protocol: ModelProtocol,
  tools: readonly ModelTool[],
  resolver?: ModelReplayResolver
): ModelMessage[] {
  const output: ModelMessage[] = []
  const system = protocol === 'responses' ? body.instructions : body.system
  if (system !== undefined && system !== null) {
    output.push({ role: 'system', content: readModelContent(system, protocol) })
  }
  const input = protocol === 'responses' ? body.input : body.messages
  if (typeof input === 'string' && protocol === 'responses') {
    return [...output, { role: 'user', content: [{ type: 'text', text: input }] }]
  }
  for (const row of protocolArray(input).map(protocolObject)) {
    if (protocol === 'responses') {
      if (row.type === 'additional_tools') {
        continue
      }
      if (row.type === 'function_call' || row.type === 'custom_tool_call') {
        appendAssistant(output, { calls: [responseCall(row, tools)] })
        continue
      }
      if (row.type === 'function_call_output' || row.type === 'custom_tool_call_output') {
        output.push({
          role: 'tool',
          callId: protocolName(row.call_id),
          content: readModelContent(row.output, protocol),
          ...(row.type === 'custom_tool_call_output' ? { custom: true } : {})
        })
        continue
      }
      if (row.type === 'reasoning') {
        const replay = resolveModelReplay(row.id, resolver)
        const summary = protocolArray(row.summary ?? [])
          .map((value) => {
            const part = protocolObject(value)
            if (part.type !== 'summary_text') {
              throw new ModelProtocolError('Unsupported reasoning summary type.')
            }
            return protocolText(part.text)
          })
          .join('\n')
        if (row.encrypted_content && !summary && !replay) {
          throw new ModelProtocolError(
            'Encrypted reasoning without a summary cannot be translated.'
          )
        }
        if (summary || replay) {
          appendAssistant(output, { reasoning: summary, ...(replay ? { replay: [replay] } : {}) })
        }
        continue
      }
      if (row.type !== undefined && row.type !== 'message') {
        throw new ModelProtocolError(`Cannot translate input type ${String(row.type)}.`)
      }
    }
    if (protocol === 'anthropic') {
      output.push(...anthropicMessage(row, tools, resolver))
      continue
    }
    const role = row.role === 'developer' ? 'system' : row.role
    if (role !== 'system' && role !== 'assistant' && role !== 'user' && role !== 'tool') {
      throw new ModelProtocolError('Invalid model message role.')
    }
    const calls = protocolArray(row.tool_calls ?? []).map((value): ModelToolCall => {
      const call = protocolObject(value)
      if (call.type !== 'function' || role !== 'assistant') {
        throw new ModelProtocolError('Unsupported tool call type or role.')
      }
      const fn = protocolObject(call.function)
      const args = protocolText(fn.arguments)
      protocolJsonObject(args)
      return { id: protocolName(call.id), name: modelToolName(tools, fn.name), arguments: args }
    })
    const message: ModelMessage = {
      role,
      content: readModelContent(row.content, protocol),
      ...(calls.length ? { calls } : {}),
      ...(role === 'tool' ? { callId: protocolName(row.tool_call_id) } : {}),
      ...(row.reasoning_content == null ? {} : { reasoning: protocolText(row.reasoning_content) })
    }
    if (protocol === 'responses' && role === 'assistant') {
      appendAssistant(output, message)
    } else {
      output.push(message)
    }
  }
  return output
}
