import {
  ModelProtocolError,
  protocolIndex,
  protocolName,
  protocolObject,
  protocolText,
  type JsonObject,
  type ModelDelta
} from './model-protocol-types'
import {
  EMPTY_MODEL_USAGE,
  modelFinish,
  readModelUsage,
  type ModelFinish
} from './model-response-values'

type Block = {
  type: string
  input?: string
  arguments: boolean
  closed: boolean
  thinking?: string
  signature?: string
}

export class ModelAnthropicStream {
  completed = false
  private started = false
  private stop: ModelFinish | undefined
  private usage = EMPTY_MODEL_USAGE
  private readonly blocks = new Map<number, Block>()

  consume(row: JsonObject): ModelDelta[] {
    if (this.completed) {
      throw new ModelProtocolError('Data arrived after the model completion event.', 502)
    }
    if (row.type === 'ping') {
      return []
    }
    if (row.type === 'message_start') {
      if (this.started) {
        throw new ModelProtocolError('Duplicate model message start.', 502)
      }
      this.started = true
      const message = protocolObject(row.message)
      this.usage = readModelUsage(protocolObject(message.usage), 'anthropic')
      return [{ kind: 'usage', usage: this.usage }]
    }
    if (!this.started) {
      throw new ModelProtocolError('Model content arrived before message_start.', 502)
    }
    if (row.type === 'message_delta') {
      const output: ModelDelta[] = []
      const delta = protocolObject(row.delta)
      if (delta.stop_reason != null) {
        if (this.stop) {
          throw new ModelProtocolError('Duplicate model finish reason.', 502)
        }
        this.stop = modelFinish(delta.stop_reason)
      }
      if (row.usage) {
        this.usage = readModelUsage(protocolObject(row.usage), 'anthropic', this.usage)
        output.push({ kind: 'usage', usage: this.usage })
      }
      return output
    }
    if (row.type === 'message_stop') {
      if (!this.stop || [...this.blocks.values()].some((block) => !block.closed)) {
        throw new ModelProtocolError(
          'The model stopped with unfinished content or no finish reason.',
          502
        )
      }
      this.completed = true
      return [this.stop]
    }
    if (this.stop) {
      throw new ModelProtocolError('Content arrived after the model finish reason.', 502)
    }
    const index = protocolIndex(row.index)
    if (row.type === 'content_block_start') {
      return this.startBlock(index, protocolObject(row.content_block))
    }
    const block = this.blocks.get(index)
    if (!block || block.closed) {
      throw new ModelProtocolError('Model delta refers to an unopened content block.', 502)
    }
    if (row.type === 'content_block_stop') {
      block.closed = true
      if (block.type === 'thinking' && block.signature) {
        return [
          {
            kind: 'replay',
            replay: {
              protocol: 'anthropic',
              thinking: block.thinking ?? '',
              signature: block.signature
            }
          }
        ]
      }
      return block.type === 'tool_use' && !block.arguments
        ? [{ kind: 'tool', index, arguments: block.input }]
        : []
    }
    if (row.type !== 'content_block_delta') {
      throw new ModelProtocolError(`Unknown Messages event ${String(row.type)}.`, 502)
    }
    const delta = protocolObject(row.delta)
    if (block.type === 'text' && delta.type === 'text_delta') {
      return [{ kind: 'text', text: protocolText(delta.text) }]
    }
    if (block.type === 'thinking' && delta.type === 'thinking_delta') {
      const text = protocolText(delta.thinking)
      block.thinking = (block.thinking ?? '') + text
      return [{ kind: 'reasoning', text }]
    }
    if (block.type === 'thinking' && delta.type === 'signature_delta') {
      block.signature = (block.signature ?? '') + protocolText(delta.signature)
      return []
    }
    if (block.type === 'tool_use' && delta.type === 'input_json_delta') {
      if (!block.arguments && block.input !== '{}') {
        throw new ModelProtocolError(
          'Tool arguments have conflicting initial and streamed values.',
          502
        )
      }
      block.arguments = true
      return [{ kind: 'tool', index, arguments: protocolText(delta.partial_json) }]
    }
    throw new ModelProtocolError(`Cannot translate Messages delta ${String(delta.type)}.`, 502)
  }

  private startBlock(index: number, block: JsonObject): ModelDelta[] {
    if (this.blocks.has(index)) {
      throw new ModelProtocolError('Duplicate model content block.', 502)
    }
    const type = protocolText(block.type)
    if (!['text', 'thinking', 'tool_use'].includes(type)) {
      throw new ModelProtocolError(`Cannot translate response content ${type}.`, 502)
    }
    this.blocks.set(index, {
      type,
      arguments: false,
      closed: false,
      ...(type === 'tool_use' ? { input: JSON.stringify(protocolObject(block.input)) } : {}),
      ...(type === 'thinking'
        ? {
            thinking: protocolText(block.thinking),
            signature: block.signature == null ? '' : protocolText(block.signature)
          }
        : {})
    })
    if (type === 'tool_use') {
      return [{ kind: 'tool', index, id: protocolName(block.id), name: protocolName(block.name) }]
    }
    const text = protocolText(type === 'text' ? block.text : block.thinking)
    return text ? [{ kind: type === 'text' ? 'text' : 'reasoning', text }] : []
  }
}
