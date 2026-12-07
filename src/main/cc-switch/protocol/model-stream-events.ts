import type { JsonObject, ModelProtocol } from './model-protocol-types'
import { customToolInput, modelPartItem, type ModelPart } from './model-stream-items'

export class ModelStreamEvents {
  private sequence = 0

  constructor(
    private readonly protocol: ModelProtocol,
    private readonly emit: (event: string, payload: JsonObject) => void
  ) {}

  send(type: string, payload: JsonObject): void {
    this.emit(type, {
      type,
      ...(this.protocol === 'responses' ? { sequence_number: this.sequence++ } : {}),
      ...payload
    })
  }

  startPart(index: number, part: ModelPart): void {
    if (this.protocol === 'anthropic') {
      this.send('content_block_start', {
        index,
        content_block: modelPartItem(part, this.protocol, 'in_progress')
      })
      return
    }
    this.send('response.output_item.added', {
      output_index: index,
      item: modelPartItem(part, this.protocol, 'in_progress')
    })
    if (part.kind === 'text') {
      this.send('response.content_part.added', {
        item_id: part.id,
        output_index: index,
        content_index: 0,
        part: { type: 'output_text', text: '', annotations: [] }
      })
    } else if (part.kind === 'reasoning') {
      this.send('response.reasoning_summary_part.added', {
        item_id: part.id,
        output_index: index,
        summary_index: 0,
        part: { type: 'summary_text', text: '' }
      })
    }
  }

  partDelta(index: number, part: ModelPart, kind: string, text: string): void {
    if (this.protocol === 'anthropic') {
      const delta =
        kind === 'arguments'
          ? { type: 'input_json_delta', partial_json: text }
          : kind === 'reasoning'
            ? { type: 'thinking_delta', thinking: text }
            : { type: 'text_delta', text }
      this.send('content_block_delta', { index, delta })
      return
    }
    const type =
      kind === 'arguments'
        ? 'response.function_call_arguments.delta'
        : kind === 'custom'
          ? 'response.custom_tool_call_input.delta'
          : kind === 'reasoning'
            ? 'response.reasoning_summary_text.delta'
            : 'response.output_text.delta'
    this.send(type, {
      item_id: part.id,
      output_index: index,
      ...(kind === 'reasoning'
        ? { summary_index: 0 }
        : kind === 'text'
          ? { content_index: 0 }
          : {}),
      delta: text
    })
  }

  finishPart(index: number, part: ModelPart, status: string): void {
    if (this.protocol === 'anthropic') {
      if (part.replayToken) {
        this.send('content_block_delta', {
          index,
          delta: { type: 'signature_delta', signature: part.replayToken }
        })
      }
      this.send('content_block_stop', { index })
      return
    }
    const base = { item_id: part.id, output_index: index }
    if (part.kind === 'tool') {
      if (part.tool?.custom) {
        const input = customToolInput(part)
        this.partDelta(index, part, 'custom', input)
        this.send('response.custom_tool_call_input.done', { ...base, input })
      } else {
        this.send('response.function_call_arguments.done', { ...base, arguments: part.text })
      }
    } else if (part.kind === 'text') {
      this.send('response.output_text.done', {
        ...base,
        content_index: 0,
        text: part.text,
        logprobs: []
      })
      this.send('response.content_part.done', {
        ...base,
        content_index: 0,
        part: { type: 'output_text', text: part.text, annotations: [] }
      })
    } else {
      this.send('response.reasoning_summary_text.done', {
        ...base,
        summary_index: 0,
        text: part.text
      })
      this.send('response.reasoning_summary_part.done', {
        ...base,
        summary_index: 0,
        part: { type: 'summary_text', text: part.text }
      })
    }
    this.send('response.output_item.done', {
      output_index: index,
      item: modelPartItem(part, this.protocol, status)
    })
  }
}
