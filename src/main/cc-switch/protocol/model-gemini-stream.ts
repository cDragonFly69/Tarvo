import {
  ModelProtocolError,
  protocolArray,
  protocolIndex,
  protocolName,
  protocolObject,
  protocolText,
  type JsonObject,
  type ModelDelta,
  type ModelUsage
} from './model-protocol-types'
import type { ModelFinish } from './model-response-values'

const CONTENT_FILTER_REASONS = new Set([
  'SAFETY',
  'RECITATION',
  'BLOCKLIST',
  'PROHIBITED_CONTENT',
  'SPII',
  'IMAGE_SAFETY'
])

function readGeminiUsage(row: JsonObject): ModelUsage {
  const count = (value: unknown): number => (value == null ? 0 : protocolIndex(value))
  const input = count(row.promptTokenCount)
  const output = count(row.candidatesTokenCount) + count(row.thoughtsTokenCount)
  const cached = count(row.cachedContentTokenCount)
  if (cached > input) {
    throw new ModelProtocolError('Cached usage exceeds input usage.', 502)
  }
  return { input, output, cached }
}

function geminiFinish(value: unknown, sawToolCall: boolean): ModelFinish {
  const reason = String(value)
  if (reason === 'STOP') {
    return { kind: 'finish', reason: sawToolCall ? 'tool_calls' : 'stop' }
  }
  if (reason === 'MAX_TOKENS') {
    return { kind: 'finish', reason: 'length' }
  }
  if (CONTENT_FILTER_REASONS.has(reason)) {
    return { kind: 'finish', reason: 'content_filter' }
  }
  if (reason === 'MALFORMED_FUNCTION_CALL') {
    throw new ModelProtocolError('The Gemini model returned a malformed function call.', 502)
  }
  throw new ModelProtocolError(`Unsupported Gemini completion status ${reason}.`, 502)
}

export class ModelGeminiStream {
  completed = false
  private nextToolIndex = 0
  private sawToolCall = false
  private finishReason: unknown

  consume(row: JsonObject): ModelDelta[] {
    if (this.completed) {
      throw new ModelProtocolError('Data arrived after the model completion event.', 502)
    }
    const output: ModelDelta[] = []
    if (row.candidates != null) {
      const candidates = protocolArray(row.candidates)
      if (candidates.length > 0) {
        const candidate = protocolObject(candidates[0])
        if (candidate.content != null) {
          const content = protocolObject(candidate.content)
          for (const rawPart of protocolArray(content.parts ?? [])) {
            const part = protocolObject(rawPart)
            if (part.text != null) {
              const text = protocolText(part.text)
              if (text.length > 0) {
                output.push({ kind: part.thought === true ? 'reasoning' : 'text', text })
              }
            }
            if (part.functionCall != null) {
              const call = protocolObject(part.functionCall)
              const index = this.nextToolIndex++
              const id =
                typeof call.id === 'string' && call.id.trim()
                  ? protocolName(call.id)
                  : `gemini_call_${index}`
              const args = call.args == null ? {} : protocolObject(call.args)
              this.sawToolCall = true
              output.push({
                kind: 'tool',
                index,
                id,
                name: protocolName(call.name),
                arguments: JSON.stringify(args)
              })
            }
          }
        }
        if (
          candidate.finishReason != null &&
          candidate.finishReason !== 'FINISH_REASON_UNSPECIFIED'
        ) {
          this.finishReason = candidate.finishReason
        }
      }
    }
    if (row.usageMetadata != null) {
      output.push({
        kind: 'usage',
        usage: readGeminiUsage(protocolObject(row.usageMetadata))
      })
    }
    return output
  }

  done(input: 'sse' | 'complete-json' = 'sse'): ModelDelta[] {
    if (this.completed) {
      throw new ModelProtocolError('Duplicate Gemini stream completion.', 502)
    }
    // A closed SSE body may be truncated; only an explicit reason proves the candidate ended.
    if (input === 'sse' && this.finishReason == null) {
      throw new ModelProtocolError('The Gemini model stream ended without a finish reason.', 502)
    }
    this.completed = true
    const stop: ModelFinish =
      this.finishReason != null
        ? geminiFinish(this.finishReason, this.sawToolCall)
        : { kind: 'finish', reason: this.sawToolCall ? 'tool_calls' : 'stop' }
    return [stop]
  }
}

export function readGeminiResponse(row: JsonObject): ModelDelta[] {
  const stream = new ModelGeminiStream()
  return [...stream.consume(row), ...stream.done('complete-json')]
}
