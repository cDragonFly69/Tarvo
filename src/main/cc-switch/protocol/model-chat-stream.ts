import {
  ModelProtocolError,
  protocolArray,
  protocolIndex,
  protocolObject,
  protocolText,
  type JsonObject,
  type ModelDelta
} from './model-protocol-types'
import {
  assertKnownFields,
  modelFinish,
  readModelUsage,
  type ModelFinish
} from './model-response-values'

export class ModelChatStream {
  completed = false
  private stop: ModelFinish | undefined

  consume(row: JsonObject): ModelDelta[] {
    if (this.completed) {
      throw new ModelProtocolError('Data arrived after the model completion event.', 502)
    }
    if (
      row.type !== undefined ||
      (row.object !== undefined && row.object !== 'chat.completion.chunk') ||
      (row.choices === undefined && row.usage === undefined)
    ) {
      throw new ModelProtocolError('Unsupported Chat Completions stream event.', 502)
    }
    const output: ModelDelta[] = []
    for (const raw of protocolArray(row.choices ?? [])) {
      const choice = protocolObject(raw)
      if (choice.index !== undefined && choice.index !== 0) {
        throw new ModelProtocolError('Multiple model choices cannot be translated.', 502)
      }
      const delta = protocolObject(choice.delta ?? {})
      assertKnownFields(delta, ['role', 'content', 'reasoning_content', 'tool_calls', 'refusal'])
      if (delta.refusal) {
        throw new ModelProtocolError('The model provider refused this response.', 422)
      }
      if (this.stop && Object.values(delta).some((value) => value != null && value !== '')) {
        throw new ModelProtocolError('Content arrived after the model finish reason.', 502)
      }
      if (delta.content != null) {
        output.push({ kind: 'text', text: protocolText(delta.content) })
      }
      if (delta.reasoning_content != null) {
        output.push({ kind: 'reasoning', text: protocolText(delta.reasoning_content) })
      }
      for (const rawTool of protocolArray(delta.tool_calls ?? [])) {
        const tool = protocolObject(rawTool)
        if (tool.type !== undefined && tool.type !== 'function') {
          throw new ModelProtocolError('Unsupported streaming tool type.', 502)
        }
        const fn = protocolObject(tool.function ?? {})
        output.push({
          kind: 'tool',
          index: protocolIndex(tool.index),
          ...(tool.id == null ? {} : { id: protocolText(tool.id) }),
          ...(fn.name == null ? {} : { name: protocolText(fn.name) }),
          ...(fn.arguments == null ? {} : { arguments: protocolText(fn.arguments) })
        })
      }
      if (choice.finish_reason != null) {
        if (this.stop) {
          throw new ModelProtocolError('Duplicate model finish reason.', 502)
        }
        this.stop = modelFinish(choice.finish_reason)
      }
    }
    if (row.usage != null) {
      output.push({
        kind: 'usage',
        usage: readModelUsage(protocolObject(row.usage), 'chat-completions')
      })
    }
    return output
  }

  done(): ModelDelta[] {
    if (!this.stop || this.completed) {
      throw new ModelProtocolError('The model ended without a valid finish reason.', 502)
    }
    this.completed = true
    return [this.stop]
  }
}
