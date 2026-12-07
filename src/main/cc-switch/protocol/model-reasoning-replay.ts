import {
  MODEL_REPLAY_TOKEN_PREFIX,
  ModelProtocolError,
  protocolObject,
  protocolText,
  type JsonObject,
  type ModelMessage,
  type ModelProtocol,
  type ModelReasoningReplay,
  type ModelReplayResolver
} from './model-protocol-types'

export function resolveModelReplay(
  value: unknown,
  resolver?: ModelReplayResolver
): ModelReasoningReplay | undefined {
  if (typeof value !== 'string' || !value.startsWith(MODEL_REPLAY_TOKEN_PREFIX)) {
    return undefined
  }
  const replay = resolver?.(value)
  if (!replay) {
    throw new ModelProtocolError(
      'Model reasoning state is unavailable or belongs to another source or model. Start a new conversation.'
    )
  }
  return readModelReasoningReplay(replay)
}

export function readModelReasoningReplay(value: unknown): ModelReasoningReplay {
  const replay = protocolObject(value)
  if (replay.protocol === 'anthropic') {
    const thinking = protocolText(replay.thinking)
    const signature = protocolText(replay.signature)
    if (!signature) {
      throw new ModelProtocolError('Stored reasoning has no provider signature.')
    }
    return { protocol: 'anthropic', thinking, signature }
  } else if (replay.protocol === 'responses') {
    const item = protocolObject(replay.item)
    if (item.type !== 'reasoning' || !protocolText(item.encrypted_content)) {
      throw new ModelProtocolError('Stored reasoning has no provider state.')
    }
    return { protocol: 'responses', item }
  } else if (replay.protocol === 'summary') {
    return { protocol: 'summary', text: protocolText(replay.text) }
  }
  throw new ModelProtocolError('Unsupported stored reasoning protocol.')
}

export function writeModelReasoning(message: ModelMessage, protocol: ModelProtocol): JsonObject[] {
  const replays = message.replay ?? []
  if (!replays.length) {
    return !message.reasoning
      ? []
      : protocol === 'responses'
        ? [{ type: 'reasoning', summary: [{ type: 'summary_text', text: message.reasoning }] }]
        : [{ type: 'text', text: `Reasoning summary:\n${message.reasoning}` }]
  }
  return replays.flatMap((replay): JsonObject[] => {
    if (replay.protocol === 'summary') {
      return protocol === 'responses'
        ? [{ type: 'reasoning', summary: [{ type: 'summary_text', text: replay.text }] }]
        : [{ type: 'text', text: `Reasoning summary:\n${replay.text}` }]
    }
    if (replay.protocol !== protocol) {
      throw new ModelProtocolError(
        'Reasoning state cannot be replayed to a different API protocol.'
      )
    }
    return replay.protocol === 'responses'
      ? [replay.item]
      : [{ type: 'thinking', thinking: replay.thinking, signature: replay.signature }]
  })
}
