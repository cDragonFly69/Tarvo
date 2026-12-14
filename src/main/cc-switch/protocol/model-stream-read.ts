// CLIProxyAPI event mappings, adapted to the repository's bounded EventSource parser (MIT).
import { createParser } from '../../tavro-tools/translation/eventsource-parser/parse'
import { readFetchResponseJsonWithinLimit } from '../../../shared/network/fetch-response-body'
import { ModelAnthropicStream } from './model-anthropic-stream'
import { ModelChatStream } from './model-chat-stream'
import { ModelGeminiStream } from './model-gemini-stream'
import { ModelResponsesStream } from './model-responses-stream'
import { assertModelResponse } from './model-response-values'
import { decodeProviderResponseFrameViaRust } from '../../rate-limits/rust-provider-protocol-client'
import {
  ModelProtocolError,
  protocolObject,
  type ModelDelta,
  type ModelProtocol
} from './model-protocol-types'

const MAX_STREAM_BYTES = 32 * 1024 * 1024
const MAX_EVENT_BYTES = 4 * 1024 * 1024

export async function* readModelStream(
  response: Response,
  protocol: ModelProtocol
): AsyncGenerator<ModelDelta> {
  if (response.headers.get('content-type')?.includes('application/json')) {
    const payload = await readFetchResponseJsonWithinLimit(response, MAX_STREAM_BYTES)
    const decoded = await decodeProviderResponseFrameViaRust({ protocol, payload })
    yield* decoded.deltas
    return
  }
  if (!response.body || !response.headers.get('content-type')?.includes('text/event-stream')) {
    await response.body?.cancel()
    throw new ModelProtocolError('The model API did not return an event stream.', 502)
  }
  const state =
    protocol === 'anthropic'
      ? new ModelAnthropicStream()
      : protocol === 'responses'
        ? new ModelResponsesStream()
        : protocol === 'gemini'
          ? new ModelGeminiStream()
          : new ModelChatStream()
  const queued: { data: string; event?: string }[] = []
  const parser = createParser({
    maxBufferSize: MAX_EVENT_BYTES,
    onEvent: (event) => queued.push(event),
    onError: (error) => {
      throw new ModelProtocolError(error.message, 502)
    }
  })
  const reader = response.body.getReader()
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let bytes = 0
  let tail = ''
  try {
    for (;;) {
      const chunk = await reader.read()
      if (!chunk.done) {
        bytes += chunk.value.byteLength
        if (bytes > MAX_STREAM_BYTES) {
          throw new ModelProtocolError('The model response exceeded the size limit.', 502)
        }
      }
      const text = chunk.done ? decoder.decode() : decoder.decode(chunk.value, { stream: true })
      tail = (tail + text).slice(-1)
      parser.feed(text)
      // The SSE parser defers a final CR in case the next chunk begins with LF.
      if (chunk.done && tail === '\r') {
        parser.feed('\n')
      }
      for (const { data, event } of queued.splice(0)) {
        if (data === '[DONE]') {
          if (state instanceof ModelChatStream) {
            yield* state.done()
          } else if (!state.completed) {
            throw new ModelProtocolError('Unexpected completion marker.', 502)
          }
          continue
        }
        if (Buffer.byteLength(data, 'utf8') > MAX_EVENT_BYTES) {
          throw new ModelProtocolError('The model event exceeded the size limit.', 502)
        }
        const row = protocolObject(JSON.parse(data))
        if (event && row.type && event !== row.type) {
          throw new ModelProtocolError('Model event type does not match its payload.', 502)
        }
        if (event && !row.type && protocol !== 'chat-completions' && protocol !== 'gemini') {
          row.type = event
        }
        assertModelResponse(row)
        yield* state.consume(row)
      }
      if (chunk.done) {
        if (state instanceof ModelGeminiStream && !state.completed) {
          yield* state.done()
        }
        break
      }
    }
    if (!state.completed) {
      throw new ModelProtocolError('The model stream ended before its completion event.', 502)
    }
  } finally {
    try {
      await reader.cancel()
    } finally {
      reader.releaseLock()
    }
  }
}
