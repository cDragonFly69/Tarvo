// Ported from CLIProxyAPI's Messages/Responses request mappings (ce07d189, MIT).
import { anthropicContent } from './model-content'
import { writeGeminiRequest } from './model-gemini-request'
import { writeModelReasoning } from './model-reasoning-replay'
import {
  findModelTool,
  modelToolDescription,
  responsesToolIdentity,
  writeResponsesTools
} from './model-tools'
import {
  ModelProtocolError,
  plainModelContent,
  protocolJsonObject,
  protocolText,
  type JsonObject,
  type ModelMessage,
  type ModelProtocol,
  type ModelRequest
} from './model-protocol-types'

function toolOutput(message: ModelMessage): string {
  const text = plainModelContent(message.content)
  return message.isError ? JSON.stringify({ is_error: true, content: text }) : text
}

function responseInput(request: ModelRequest): JsonObject[] {
  const calls = new Map(
    request.messages.flatMap((message) =>
      (message.calls ?? []).map((call) => [call.id, call] as const)
    )
  )
  return request.messages.flatMap((message): JsonObject[] => {
    if (message.role === 'tool') {
      const custom = message.custom || calls.get(message.callId!)?.custom
      return [
        {
          type: custom ? 'custom_tool_call_output' : 'function_call_output',
          call_id: message.callId,
          output: message.isError
            ? toolOutput(message)
            : message.content.map((part) =>
                part.type === 'text'
                  ? { type: 'input_text', text: part.text }
                  : {
                      type: 'input_image',
                      image_url: part.image_url.url,
                      detail: part.image_url.detail
                    }
              )
        }
      ]
    }
    const content = message.content.map((part) => {
      if (part.type === 'text') {
        return {
          type: message.role === 'assistant' ? 'output_text' : 'input_text',
          text: part.text
        }
      }
      if (message.role !== 'user') {
        throw new ModelProtocolError('Responses images require a user message.')
      }
      return { type: 'input_image', image_url: part.image_url.url, detail: part.image_url.detail }
    })
    return [
      ...writeModelReasoning(message, 'responses'),
      ...(content.length ? [{ type: 'message', role: message.role, content }] : []),
      ...(message.calls ?? []).map((call) => {
        const tool = findModelTool(request.tools, call.name)
        const custom = call.custom ?? tool?.custom
        return {
          type: custom ? 'custom_tool_call' : 'function_call',
          call_id: call.id,
          ...(tool ? responsesToolIdentity(tool) : { name: call.name, namespace: call.namespace }),
          ...(custom
            ? { input: protocolText(protocolJsonObject(call.arguments).input) }
            : { arguments: call.arguments })
        }
      })
    ]
  })
}

export function writeModelRequest(request: ModelRequest, protocol: ModelProtocol): JsonObject {
  if (protocol === 'gemini') {
    return writeGeminiRequest(request)
  }
  const base = {
    model: request.model,
    stream: true,
    ...(request.temperature === undefined ? {} : { temperature: request.temperature }),
    ...(request.topP === undefined ? {} : { top_p: request.topP })
  }
  if (protocol === 'chat-completions') {
    return {
      ...base,
      stream_options: { include_usage: true },
      messages: request.messages.map((message) => ({
        role: message.role,
        content:
          message.role === 'tool'
            ? toolOutput(message)
            : message.content.every((part) => part.type === 'text')
              ? plainModelContent(message.content)
              : message.content,
        ...(message.calls
          ? {
              tool_calls: message.calls.map((call) => ({
                id: call.id,
                type: 'function',
                function: { name: call.name, arguments: call.arguments }
              }))
            }
          : {}),
        ...(message.callId ? { tool_call_id: message.callId } : {}),
        ...(message.reasoning ? { reasoning_content: message.reasoning } : {})
      })),
      ...(request.tools.length
        ? {
            tools: request.tools.map((tool) => ({
              type: 'function',
              function: {
                name: tool.name,
                description: modelToolDescription(tool),
                parameters: tool.parameters,
                strict: tool.strict
              }
            }))
          }
        : {}),
      ...(request.choice
        ? {
            tool_choice:
              typeof request.choice === 'string'
                ? request.choice
                : { type: 'function', function: request.choice }
          }
        : {}),
      ...(request.maxTokens === undefined ? {} : { max_tokens: request.maxTokens }),
      ...(request.effort ? { reasoning_effort: request.effort } : {}),
      ...(request.stop ? { stop: request.stop } : {}),
      ...(request.parallelTools === undefined ? {} : { parallel_tool_calls: request.parallelTools })
    }
  }
  if (protocol === 'responses') {
    if (request.stop?.length) {
      throw new ModelProtocolError('Stop sequences cannot be translated to Responses.')
    }
    const chosen =
      typeof request.choice === 'object'
        ? findModelTool(request.tools, request.choice.name)
        : undefined
    return {
      ...base,
      store: false,
      include: ['reasoning.encrypted_content'],
      input: responseInput(request),
      ...(request.tools.length ? { tools: writeResponsesTools(request.tools) } : {}),
      ...(request.choice
        ? {
            tool_choice:
              typeof request.choice === 'string'
                ? request.choice
                : {
                    type: chosen?.custom ? 'custom' : 'function',
                    ...(chosen ? responsesToolIdentity(chosen) : request.choice)
                  }
          }
        : {}),
      ...(request.maxTokens === undefined ? {} : { max_output_tokens: request.maxTokens }),
      ...(request.effort ? { reasoning: { effort: request.effort } } : {}),
      ...(request.parallelTools === undefined ? {} : { parallel_tool_calls: request.parallelTools })
    }
  }
  const messages: JsonObject[] = []
  for (const message of request.messages.filter((entry) => entry.role !== 'system')) {
    const role = message.role === 'tool' ? 'user' : message.role
    const content =
      message.role === 'tool'
        ? [
            {
              type: 'tool_result',
              tool_use_id: message.callId,
              content: anthropicContent(message.content),
              ...(message.isError ? { is_error: true } : {})
            }
          ]
        : [
            ...writeModelReasoning(message, 'anthropic'),
            ...anthropicContent(message.content),
            ...(message.calls ?? []).map((call) => ({
              type: 'tool_use',
              id: call.id,
              name: call.name,
              input: protocolJsonObject(call.arguments)
            }))
          ]
    const previous = messages.at(-1)
    if (previous?.role === role && Array.isArray(previous.content)) {
      messages[messages.length - 1] = { role, content: [...previous.content, ...content] }
    } else if (content.length) {
      messages.push({ role, content })
    }
  }
  const choice = request.choice ?? (request.parallelTools === undefined ? undefined : 'auto')
  return {
    ...base,
    max_tokens: request.maxTokens ?? 8192,
    system: request.messages
      .filter((entry) => entry.role === 'system')
      .map((entry) => ({ type: 'text', text: plainModelContent(entry.content) })),
    messages,
    ...(request.tools.length
      ? {
          tools: request.tools.map((tool) => ({
            name: tool.name,
            description: modelToolDescription(tool),
            input_schema: tool.parameters
          }))
        }
      : {}),
    ...(choice
      ? {
          tool_choice: {
            ...(typeof choice === 'string'
              ? { type: choice === 'required' ? 'any' : choice }
              : { type: 'tool', name: choice.name }),
            ...(request.parallelTools === undefined
              ? {}
              : { disable_parallel_tool_use: !request.parallelTools })
          }
        }
      : {}),
    ...(request.effort
      ? { thinking: { type: 'adaptive' }, output_config: { effort: request.effort } }
      : {}),
    ...(request.stop ? { stop_sequences: request.stop } : {})
  }
}
