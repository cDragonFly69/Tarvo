// CLIProxyAPI completion event mappings, adapted to Tavro's stream ownership (MIT).
import { randomUUID } from 'node:crypto'
import {
  MODEL_REPLAY_TOKEN_PREFIX,
  ModelProtocolError,
  protocolName,
  type JsonObject,
  type ModelDelta,
  type ModelProtocol,
  type ModelReplayRecorder,
  type ModelRequest
} from './model-protocol-types'
import { EMPTY_MODEL_USAGE, type ModelFinish } from './model-response-values'
import { findModelTool } from './model-tools'
import { ModelStreamEvents } from './model-stream-events'
import {
  modelPartItem,
  modelResponseUsage,
  validateModelPart,
  type ModelPart
} from './model-stream-items'

export class ModelStreamWriter {
  private readonly id = `tavro_${randomUUID().replaceAll('-', '')}`
  private readonly createdAt = Math.floor(Date.now() / 1000)
  private readonly parts: ModelPart[] = []
  private readonly tools = new Map<number, number>()
  private usage = EMPTY_MODEL_USAGE
  private reason: ModelFinish['reason'] | undefined
  private readonly events: ModelStreamEvents
  private state: 'new' | 'active' | 'completed' = 'new'

  constructor(
    private readonly request: ModelRequest,
    private readonly protocol: ModelProtocol,
    emit: (event: string, payload: JsonObject) => void,
    private readonly recorder?: ModelReplayRecorder
  ) {
    this.events = new ModelStreamEvents(protocol, emit)
  }

  start(): void {
    if (
      this.state !== 'new' ||
      this.protocol === 'chat-completions' ||
      this.protocol === 'gemini'
    ) {
      throw new ModelProtocolError(
        'The stream writer requires a new native Messages or Responses stream.',
        502
      )
    }
    this.state = 'active'
    if (this.protocol === 'anthropic') {
      this.events.send('message_start', {
        type: 'message_start',
        message: this.response('in_progress')
      })
    } else {
      this.events.send('response.created', { response: this.response('in_progress') })
      this.events.send('response.in_progress', { response: this.response('in_progress') })
    }
  }

  consume(delta: ModelDelta): void {
    if (this.state !== 'active') {
      throw new ModelProtocolError('The model writer is not accepting content.', 502)
    }
    if (delta.kind === 'usage') {
      this.usage = delta.usage
      return
    }
    if (this.reason) {
      throw new ModelProtocolError('Model data arrived after its finish reason.', 502)
    }
    if (delta.kind === 'finish') {
      this.reason = delta.reason
      return
    }
    if (delta.kind === 'tool') {
      this.toolDelta(delta)
      return
    }
    if (delta.kind === 'replay') {
      this.reasoningReplay(delta)
      return
    }
    let index = this.parts.length - 1
    if (this.parts[index]?.kind !== delta.kind || this.parts[index]?.replay) {
      index = this.add({ kind: delta.kind, id: `msg_${randomUUID()}`, text: '' })
    }
    this.parts[index]!.text += delta.text
    this.events.partDelta(index, this.parts[index]!, delta.kind, delta.text)
  }

  complete(): JsonObject {
    if (this.state !== 'active' || !this.reason) {
      throw new ModelProtocolError('The model did not supply a finish reason.', 502)
    }
    if (this.reason === 'content_filter') {
      throw new ModelProtocolError('The model provider filtered this response.', 422)
    }
    if (this.reason === 'tool_calls' && !this.tools.size) {
      throw new ModelProtocolError('The model finished with no tool calls.', 502)
    }
    for (const part of this.parts) {
      validateModelPart(part)
      if (part.kind === 'reasoning' && part.replayToken) {
        this.recorder!(part.replayToken, part.replay ?? { protocol: 'summary', text: part.text })
      }
    }
    const status = this.reason === 'length' ? 'incomplete' : 'completed'
    for (const [index, part] of this.parts.entries()) {
      this.events.finishPart(index, part, status)
    }
    const result = this.response(status)
    if (this.protocol === 'anthropic') {
      this.events.send('message_delta', {
        type: 'message_delta',
        delta: { stop_reason: result.stop_reason, stop_sequence: null },
        usage: result.usage
      })
      this.events.send('message_stop', { type: 'message_stop' })
    } else {
      this.events.send(this.reason === 'length' ? 'response.incomplete' : 'response.completed', {
        response: result
      })
    }
    this.state = 'completed'
    return result
  }

  private toolDelta(delta: Extract<ModelDelta, { kind: 'tool' }>): void {
    let index = this.tools.get(delta.index)
    if (index === undefined) {
      if (!delta.id || !delta.name) {
        throw new ModelProtocolError('Tool arguments arrived before their call identity.', 502)
      }
      const tool = findModelTool(this.request.tools, delta.name, delta.namespace)
      if (!tool) {
        throw new ModelProtocolError('The model requested a tool that was not offered.', 502)
      }
      if (delta.custom && !tool.custom) {
        throw new ModelProtocolError('The model changed a function tool to a custom tool.', 502)
      }
      if (this.parts.some((part) => part.callId === delta.id)) {
        throw new ModelProtocolError('The model reused a tool call identity.', 502)
      }
      index = this.add({
        kind: 'tool',
        id: `fc_${randomUUID()}`,
        text: '',
        callId: protocolName(delta.id),
        tool,
        ...(delta.custom ? { rawCustom: true } : {})
      })
      this.tools.set(delta.index, index)
    }
    const part = this.parts[index]!
    const current = delta.name
      ? findModelTool(this.request.tools, delta.name, delta.namespace)
      : part.tool
    if (
      (delta.id && delta.id !== part.callId) ||
      (delta.namespace !== undefined && delta.namespace !== part.tool?.namespace) ||
      current !== part.tool ||
      (delta.custom && !part.rawCustom)
    ) {
      throw new ModelProtocolError('The model changed an in-flight tool identity.', 502)
    }
    part.text += delta.arguments ?? ''
    if (delta.arguments && !part.tool?.custom) {
      this.events.partDelta(index, part, 'arguments', delta.arguments)
    }
  }

  private reasoningReplay(delta: Extract<ModelDelta, { kind: 'replay' }>): void {
    if (!this.recorder) {
      throw new ModelProtocolError('Signed model reasoning requires replay storage.', 502)
    }
    let index = this.parts.findLastIndex((part) => part.kind === 'reasoning' && !part.replay)
    if (index === -1) {
      index = this.add({ kind: 'reasoning', id: '', text: '' })
    }
    this.parts[index]!.replay = delta.replay
  }

  private add(part: ModelPart): number {
    const stored =
      part.kind === 'reasoning' && this.recorder
        ? { ...part, id: MODEL_REPLAY_TOKEN_PREFIX + randomUUID().replaceAll('-', '') }
        : part
    if (stored.kind === 'reasoning' && this.recorder) {
      stored.replayToken = stored.id
    }
    const index = this.parts.push(stored) - 1
    this.events.startPart(index, stored)
    return index
  }

  private response(status: string): JsonObject {
    if (this.protocol === 'anthropic') {
      return {
        id: this.id,
        type: 'message',
        role: 'assistant',
        model: this.request.model,
        content: this.parts.map((part) => modelPartItem(part, this.protocol, status)),
        stop_reason:
          status === 'in_progress'
            ? null
            : this.reason === 'length'
              ? 'max_tokens'
              : this.tools.size
                ? 'tool_use'
                : 'end_turn',
        stop_sequence: null,
        usage: modelResponseUsage(this.usage, this.protocol)
      }
    }
    return {
      id: this.id,
      object: 'response',
      created_at: this.createdAt,
      status,
      model: this.request.model,
      output: this.parts.map((part) => modelPartItem(part, this.protocol, status)),
      ...(status === 'incomplete' ? { incomplete_details: { reason: 'max_output_tokens' } } : {}),
      usage: modelResponseUsage(this.usage, this.protocol)
    }
  }
}
