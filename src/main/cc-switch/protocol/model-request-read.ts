// Ported from CLIProxyAPI's Messages/Responses request mappings (ce07d189, MIT).
import { readModelMessages } from './model-messages-read'
import { readModelToolChoice, readModelTools } from './model-tools'
import {
  ModelProtocolError,
  protocolArray,
  protocolIndex,
  protocolName,
  protocolNumber,
  protocolObject,
  protocolText,
  type JsonObject,
  type ModelProtocol,
  type ModelReplayResolver,
  type ModelRequest
} from './model-protocol-types'

function optionalBoolean(value: unknown): boolean | undefined {
  if (value === undefined) {
    return undefined
  }
  if (typeof value !== 'boolean') {
    throw new ModelProtocolError('Expected a model protocol boolean.')
  }
  return value
}

export function readModelRequest(
  body: JsonObject,
  protocol: ModelProtocol,
  resolver?: ModelReplayResolver
): ModelRequest {
  for (const key of ['previous_response_id', 'conversation', 'response_format']) {
    if (body[key] != null) {
      throw new ModelProtocolError('Stateful or structured output requests cannot be translated.')
    }
  }
  if (
    body.text &&
    protocolObject(body.text).format &&
    protocolObject(protocolObject(body.text).format).type !== 'text'
  ) {
    throw new ModelProtocolError('Structured response formats cannot be translated.')
  }
  if (body.n !== undefined && body.n !== 1) {
    throw new ModelProtocolError('Only one response choice can be translated.')
  }
  const reasoning = body.reasoning === undefined ? {} : protocolObject(body.reasoning)
  const config = body.output_config === undefined ? {} : protocolObject(body.output_config)
  const tools = readModelTools(body, protocol)
  const max = body.max_output_tokens ?? body.max_completion_tokens ?? body.max_tokens
  const maxTokens = max === undefined ? undefined : protocolIndex(max)
  if (maxTokens === 0) {
    throw new ModelProtocolError('The output token limit must be positive.')
  }
  const temperature = protocolNumber(body.temperature)
  const topP = protocolNumber(body.top_p)
  if ((temperature !== undefined && temperature > 2) || (topP !== undefined && topP > 1)) {
    throw new ModelProtocolError('Sampling parameters are outside their supported range.')
  }
  const rawStop = body.stop_sequences ?? body.stop
  const stop =
    rawStop == null
      ? undefined
      : typeof rawStop === 'string'
        ? [rawStop]
        : protocolArray(rawStop).map(protocolText)
  const toolChoice =
    typeof body.tool_choice === 'object' && body.tool_choice ? protocolObject(body.tool_choice) : {}
  const disabled = optionalBoolean(toolChoice.disable_parallel_tool_use)
  const effort = reasoning.effort ?? config.effort ?? body.reasoning_effort
  return {
    model: protocolName(body.model),
    stream: optionalBoolean(body.stream) ?? false,
    messages: readModelMessages(body, protocol, tools, resolver),
    tools,
    choice: readModelToolChoice(body.tool_choice, protocol, tools),
    maxTokens,
    temperature,
    topP,
    stop,
    parallelTools: disabled === undefined ? optionalBoolean(body.parallel_tool_calls) : !disabled,
    ...(effort === undefined ? {} : { effort: protocolText(effort) })
  }
}
