import type { PipedProcessSpawner } from '@tavro/process-host/process-spec'
import type { NativeChatMessage } from '../../../shared/native-chat/native-chat-types'
import { isNonNegSafeInt, isRecord, streamJsonlHistoryViaRust } from './rust-jsonl-history-stream'

export type AntigravityRustHistoryEvent = {
  offset: number
  lineIndex: number
  recordId?: string
  message?: NativeChatMessage
  line?: string
}

function decodeEvent(value: unknown): AntigravityRustHistoryEvent {
  if (!isRecord(value) || !isNonNegSafeInt(value.offset) || !isNonNegSafeInt(value.lineIndex)) {
    throw new Error('Invalid Rust Antigravity history event.')
  }
  return {
    offset: value.offset,
    lineIndex: value.lineIndex,
    ...(typeof value.recordId === 'string' ? { recordId: value.recordId } : {}),
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust antigravity-history emits canonical NativeChatMessage JSON.
    ...(value.message !== undefined ? { message: value.message as NativeChatMessage } : {}),
    ...(typeof value.line === 'string' ? { line: value.line } : {})
  }
}

export async function streamAntigravityTranscriptViaRust(
  config: { emitLine?: boolean },
  chunks: AsyncIterable<Buffer | string>,
  onEvent: (event: AntigravityRustHistoryEvent) => void,
  signal?: AbortSignal,
  spawnProcess?: PipedProcessSpawner
): Promise<number> {
  return streamJsonlHistoryViaRust(
    {
      subcommand: 'antigravity-history',
      commandPrefix: 'antigravity',
      batchKind: 'antigravityBatch',
      errorKind: 'antigravityError',
      doneKind: 'antigravityHistoryDone',
      label: 'tavro-rust Antigravity history',
      startPayload: {
        emitLine: config.emitLine ?? false
      },
      decodeEvent
    },
    chunks,
    onEvent,
    signal,
    spawnProcess
  )
}
