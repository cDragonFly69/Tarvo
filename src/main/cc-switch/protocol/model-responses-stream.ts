// Adapted from CLIProxyAPI Responses stream mapping at ce07d189 (MIT).
import {
  ModelProtocolError,
  protocolArray,
  protocolIndex,
  protocolName,
  protocolObject,
  protocolText,
  type JsonObject,
  type ModelDelta
} from './model-protocol-types'
import { responseItemDeltas } from './model-response-read'
import { assertModelResponse, readModelUsage, responseFinish } from './model-response-values'

type Item = { item: JsonObject; text: string; done: boolean; replay?: string }

export class ModelResponsesStream {
  completed = false
  private readonly items = new Map<number, Item>()

  consume(row: JsonObject): ModelDelta[] {
    if (this.completed) {
      throw new ModelProtocolError('Data arrived after the model completion event.', 502)
    }
    if (row.type === 'response.created' || row.type === 'response.in_progress') {
      assertModelResponse(protocolObject(row.response))
      return []
    }
    if (row.type === 'response.completed' || row.type === 'response.incomplete') {
      return this.finish(row)
    }
    const index = protocolIndex(row.output_index)
    if (row.type === 'response.output_item.added') {
      if (this.items.has(index)) {
        throw new ModelProtocolError('Duplicate response output item.', 502)
      }
      return this.add(index, protocolObject(row.item))
    }
    const entry = this.items.get(index)
    if (!entry || entry.done) {
      throw new ModelProtocolError('Response event refers to an unopened output item.', 502)
    }
    if (row.item_id !== undefined && row.item_id !== entry.item.id) {
      throw new ModelProtocolError('Response event changed its item identity.', 502)
    }
    if (row.type === 'response.output_item.done') {
      const output = this.reconcile(index, entry, protocolObject(row.item))
      entry.done = true
      return output
    }
    if (row.type === 'response.content_part.added' || row.type === 'response.content_part.done') {
      const part = protocolObject(row.part)
      if (
        entry.item.type !== 'message' ||
        row.content_index !== 0 ||
        part.type !== 'output_text' ||
        (Array.isArray(part.annotations) && part.annotations.length)
      ) {
        throw new ModelProtocolError('Unsupported response content part.', 502)
      }
      if (row.type.endsWith('.done') && protocolText(part.text) !== entry.text) {
        throw new ModelProtocolError('Response content completion differs from streamed text.', 502)
      }
      return []
    }
    if (
      row.type === 'response.reasoning_summary_part.added' ||
      row.type === 'response.reasoning_summary_part.done'
    ) {
      if (
        entry.item.type !== 'reasoning' ||
        row.summary_index !== 0 ||
        protocolObject(row.part).type !== 'summary_text'
      ) {
        throw new ModelProtocolError('Unsupported reasoning summary part.', 502)
      }
      return []
    }
    const kind =
      entry.item.type === 'function_call'
        ? 'response.function_call_arguments'
        : entry.item.type === 'custom_tool_call'
          ? 'response.custom_tool_call_input'
          : entry.item.type === 'reasoning'
            ? 'response.reasoning_summary_text'
            : 'response.output_text'
    if (row.type !== `${kind}.delta` && row.type !== `${kind}.done`) {
      throw new ModelProtocolError(`Cannot translate Responses event ${String(row.type)}.`, 502)
    }
    if (
      (row.content_index !== undefined && row.content_index !== 0) ||
      (row.summary_index !== undefined && row.summary_index !== 0)
    ) {
      throw new ModelProtocolError(
        'Multiple content or summary parts cannot be translated in one output item.',
        502
      )
    }
    const text = protocolText(
      row.type === `${kind}.delta` ? row.delta : (row.arguments ?? row.input ?? row.text)
    )
    if (row.type === `${kind}.done`) {
      return this.appendComplete(index, entry, text)
    }
    entry.text += text
    return [this.delta(index, entry, text)]
  }

  private add(index: number, item: JsonObject): ModelDelta[] {
    protocolName(item.id)
    if (
      !['message', 'reasoning', 'function_call', 'custom_tool_call'].includes(String(item.type))
    ) {
      throw new ModelProtocolError(`Cannot translate response item ${String(item.type)}.`, 502)
    }
    const entry: Item = { item, text: '', done: false }
    this.items.set(index, entry)
    if (item.type === 'function_call' || item.type === 'custom_tool_call') {
      const text = item.arguments ?? item.input ?? ''
      entry.text = protocolText(text)
      return [
        {
          kind: 'tool',
          index,
          id: protocolName(item.call_id),
          name: protocolName(item.name),
          arguments: entry.text,
          ...(item.namespace ? { namespace: protocolName(item.namespace) } : {}),
          ...(item.type === 'custom_tool_call' ? { custom: true } : {})
        }
      ]
    }
    if (item.type === 'message' && item.role !== 'assistant') {
      throw new ModelProtocolError('Expected an assistant output message.', 502)
    }
    return this.reconcile(index, entry, item)
  }

  private delta(index: number, entry: Item, text: string): ModelDelta {
    if (entry.item.type === 'message') {
      return { kind: 'text', text }
    }
    if (entry.item.type === 'reasoning') {
      return { kind: 'reasoning', text }
    }
    return {
      kind: 'tool',
      index,
      arguments: text,
      ...(entry.item.type === 'custom_tool_call' ? { custom: true } : {})
    }
  }

  private appendComplete(index: number, entry: Item, text: string): ModelDelta[] {
    if (!text.startsWith(entry.text)) {
      throw new ModelProtocolError('Response completion differs from streamed content.', 502)
    }
    const suffix = text.slice(entry.text.length)
    entry.text = text
    return suffix ? [this.delta(index, entry, suffix)] : []
  }

  private reconcile(index: number, entry: Item, item: JsonObject): ModelDelta[] {
    for (const key of ['id', 'type', 'call_id', 'name', 'namespace']) {
      if (item[key] !== entry.item[key]) {
        throw new ModelProtocolError('Response completion changed its item identity.', 502)
      }
    }
    const deltas = responseItemDeltas(item, index)
    const text = deltas
      .map((delta) => (delta.kind === 'tool' ? delta.arguments : 'text' in delta ? delta.text : ''))
      .join('')
    const output = this.appendComplete(index, entry, text)
    for (const delta of deltas) {
      if (delta.kind !== 'replay') {
        continue
      }
      const serialized = JSON.stringify(delta.replay)
      if (entry.replay && entry.replay !== serialized) {
        throw new ModelProtocolError('Response completion changed its reasoning state.', 502)
      }
      if (!entry.replay) {
        output.push(delta)
      }
      entry.replay = serialized
    }
    return output
  }

  private finish(row: JsonObject): ModelDelta[] {
    const response = protocolObject(row.response)
    assertModelResponse(response)
    if (response.status !== (row.type === 'response.completed' ? 'completed' : 'incomplete')) {
      throw new ModelProtocolError('Response completion event contradicts its status.', 502)
    }
    const output: ModelDelta[] = []
    const items = protocolArray(response.output)
    for (const [index, raw] of items.entries()) {
      const item = protocolObject(raw)
      const previous = this.items.get(index)
      if (previous) {
        output.push(...this.reconcile(index, previous, item))
      } else {
        output.push(...responseItemDeltas(item, index))
      }
    }
    if ([...this.items.keys()].some((index) => index >= items.length)) {
      throw new ModelProtocolError('Response completion omitted streamed output.', 502)
    }
    if (response.usage) {
      output.push({
        kind: 'usage',
        usage: readModelUsage(protocolObject(response.usage), 'responses')
      })
    }
    output.push(
      responseFinish(
        response,
        items.some((raw) =>
          ['function_call', 'custom_tool_call'].includes(String(protocolObject(raw).type))
        )
      )
    )
    this.completed = true
    return output
  }
}
