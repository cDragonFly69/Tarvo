import assert from 'node:assert/strict'
import type { ServerResponse } from 'node:http'
import {
  protocolArray,
  protocolObject,
  type JsonObject
} from '../../../../src/main/cc-switch/protocol/model-protocol-types'

export const TOOL_MARKER = 'TAVRO_PROTOCOL_TOOL_RESULT_591'
export const FINAL_MARKER = 'TAVRO_PROTOCOL_VERIFIED'
const REASONING = 'Read the local verification fixture.'
const SIGNATURE = 'synthetic-provider-thinking-signature'
const ENCRYPTED = 'synthetic-provider-encrypted-reasoning'

export function fixtureReply(
  body: JsonObject,
  protocol: string,
  fixtureFile: string,
  response: ServerResponse
) {
  const history = JSON.stringify(body.messages ?? body.input)
  const hasResult = history.includes(TOOL_MARKER)
  const reasoningReplayed = history.includes(REASONING)
  const signedStateReplayed =
    protocol === 'anthropic'
      ? protocolArray(body.messages ?? [])
          .map(protocolObject)
          .some(
            (message) =>
              Array.isArray(message.content) &&
              message.content
                .map(protocolObject)
                .some(
                  (part) =>
                    part.type === 'thinking' &&
                    part.thinking === REASONING &&
                    part.signature === SIGNATURE
                )
          )
      : protocol === 'responses'
        ? protocolArray(body.input ?? [])
            .map(protocolObject)
            .some((item) => item.type === 'reasoning' && item.encrypted_content === ENCRYPTED)
        : undefined
  if (hasResult) {
    assert.ok(
      reasoningReplayed,
      'The native CLI lost reasoning state before its tool-result request'
    )
    if (protocol !== 'chat-completions') {
      assert.ok(signedStateReplayed, 'The provider signed reasoning was not restored exactly')
    }
  }
  const offered = protocolArray(body.tools ?? [])
    .map(protocolObject)
    .flatMap((tool) =>
      tool.type === 'namespace'
        ? protocolArray(tool.tools)
            .map(protocolObject)
            .map((nested) => ({ ...nested, namespace: tool.name }))
        : [tool]
    )
  const toolName = (tool: JsonObject) => {
    const name = protocolObject(tool.function ?? tool).name
    return typeof name === 'string' ? name : ''
  }
  const tool = offered.find((row) =>
    /(?:^|__|\.)Read$|(?:^|__|\.)(exec_command|shell_command|shell)$/.test(toolName(row))
  )
  assert.ok(
    tool,
    `Expected a native file-reading tool; received ${offered.map(toolName).join(', ')}`
  )
  const name = toolName(tool)
  const command = `cat '${fixtureFile.replaceAll("'", "'\\''")}'`
  const input = name.endsWith('Read')
    ? { file_path: fixtureFile }
    : name.endsWith('exec_command')
      ? { cmd: command, max_output_tokens: 1000 }
      : name.endsWith('shell_command')
        ? { command, timeout_ms: 1000 }
        : { command: ['/bin/sh', '-c', command], timeout_ms: 1000 }
  const id = 'call_tavro_fixture'
  const emit = (event: string | null, data: unknown) =>
    response.write(
      `${event ? `event: ${event}\n` : ''}data: ${typeof data === 'string' ? data : JSON.stringify(data)}\n\n`
    )
  response.writeHead(200, { 'content-type': 'text/event-stream' })
  if (protocol === 'chat-completions') {
    const chunk = (delta: unknown, finish: string | null = null) =>
      emit(null, {
        id: 'chatcmpl_fixture',
        object: 'chat.completion.chunk',
        model: body.model,
        choices: [{ index: 0, delta, finish_reason: finish }]
      })
    chunk({ role: 'assistant', reasoning_content: REASONING })
    if (hasResult) {
      chunk({ content: FINAL_MARKER }, 'stop')
    } else {
      chunk({ tool_calls: [{ index: 0, id, type: 'function', function: { name, arguments: '' } }] })
      chunk(
        { tool_calls: [{ index: 0, function: { arguments: JSON.stringify(input) } }] },
        'tool_calls'
      )
    }
    emit(null, {
      id: 'chatcmpl_fixture',
      object: 'chat.completion.chunk',
      choices: [],
      usage: { prompt_tokens: 100, completion_tokens: 20, total_tokens: 120 }
    })
    emit(null, '[DONE]')
  } else if (protocol === 'anthropic') {
    const event = (type: string, rest: JsonObject = {}) => emit(type, { type, ...rest })
    event('message_start', {
      message: {
        id: 'msg_fixture',
        type: 'message',
        role: 'assistant',
        model: body.model,
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: { input_tokens: 100, output_tokens: 0 }
      }
    })
    event('content_block_start', { index: 0, content_block: { type: 'thinking', thinking: '' } })
    event('content_block_delta', {
      index: 0,
      delta: { type: 'thinking_delta', thinking: REASONING }
    })
    event('content_block_delta', {
      index: 0,
      delta: { type: 'signature_delta', signature: SIGNATURE }
    })
    event('content_block_stop', { index: 0 })
    event('content_block_start', {
      index: 1,
      content_block: hasResult
        ? { type: 'text', text: '' }
        : { type: 'tool_use', id, name, input: {} }
    })
    event('content_block_delta', {
      index: 1,
      delta: hasResult
        ? { type: 'text_delta', text: FINAL_MARKER }
        : { type: 'input_json_delta', partial_json: JSON.stringify(input) }
    })
    event('content_block_stop', { index: 1 })
    event('message_delta', {
      delta: { stop_reason: hasResult ? 'end_turn' : 'tool_use', stop_sequence: null },
      usage: { output_tokens: 20 }
    })
    event('message_stop')
  } else {
    let sequence = 0
    const event = (type: string, rest: object) =>
      emit(type, { type, sequence_number: sequence++, ...rest })
    const item: JsonObject = hasResult
      ? { id: 'msg_fixture', type: 'message', role: 'assistant', content: [] }
      : {
          id: 'fc_fixture',
          type: 'function_call',
          call_id: id,
          name,
          arguments: '',
          ...(tool.namespace ? { namespace: tool.namespace } : {})
        }
    event('response.created', {
      response: { id: 'resp_fixture', status: 'in_progress', object: 'response', output: [] }
    })
    const reasoning = {
      id: 'rs_fixture',
      type: 'reasoning',
      status: 'completed',
      summary: [{ type: 'summary_text', text: REASONING }],
      encrypted_content: ENCRYPTED
    }
    event('response.output_item.added', {
      output_index: 0,
      item: { id: reasoning.id, type: 'reasoning', status: 'in_progress', summary: [] }
    })
    event('response.reasoning_summary_part.added', {
      item_id: reasoning.id,
      output_index: 0,
      summary_index: 0,
      part: { type: 'summary_text', text: '' }
    })
    event('response.reasoning_summary_text.delta', {
      item_id: reasoning.id,
      output_index: 0,
      summary_index: 0,
      delta: REASONING
    })
    event('response.reasoning_summary_text.done', {
      item_id: reasoning.id,
      output_index: 0,
      summary_index: 0,
      text: REASONING
    })
    event('response.reasoning_summary_part.done', {
      item_id: reasoning.id,
      output_index: 0,
      summary_index: 0,
      part: reasoning.summary[0]
    })
    event('response.output_item.done', { output_index: 0, item: reasoning })
    event('response.output_item.added', {
      output_index: 1,
      item: { ...item, status: 'in_progress' }
    })
    if (hasResult) {
      event('response.content_part.added', {
        item_id: item.id,
        output_index: 1,
        content_index: 0,
        part: { type: 'output_text', text: '', annotations: [] }
      })
      event('response.output_text.delta', {
        item_id: item.id,
        output_index: 1,
        content_index: 0,
        delta: FINAL_MARKER
      })
      const content = { type: 'output_text', text: FINAL_MARKER, annotations: [] }
      item.content = [content]
      event('response.output_text.done', {
        item_id: item.id,
        output_index: 1,
        content_index: 0,
        text: FINAL_MARKER
      })
      event('response.content_part.done', {
        item_id: item.id,
        output_index: 1,
        content_index: 0,
        part: content
      })
    } else {
      item.arguments = JSON.stringify(input)
      event('response.function_call_arguments.delta', {
        item_id: item.id,
        output_index: 1,
        delta: item.arguments
      })
      event('response.function_call_arguments.done', {
        item_id: item.id,
        output_index: 1,
        arguments: item.arguments
      })
    }
    item.status = 'completed'
    event('response.output_item.done', { output_index: 1, item })
    event('response.completed', {
      response: {
        id: 'resp_fixture',
        object: 'response',
        model: body.model,
        status: 'completed',
        output: [reasoning, item],
        usage: { input_tokens: 100, output_tokens: 20, total_tokens: 120 }
      }
    })
  }
  response.end()
  return {
    model: body.model,
    tool: name,
    returnedToolResult: hasResult,
    reasoningReplayed,
    signedStateReplayed
  }
}
