import type { PipedProcessSpawner } from '@tavro/process-host/process-spec'
import type { NativeChatMessage } from '../../../shared/native-chat/native-chat-types'
import { isNonNegSafeInt, isRecord, streamJsonlHistoryViaRust } from './rust-jsonl-history-stream'

export type OmpRustHistoryEvent = {
  offset: number
  lineIndex: number
  fallbackId: string
  message?: NativeChatMessage
  line?: string
}

function decodeEvent(value: unknown): OmpRustHistoryEvent {
  if (
    !isRecord(value) ||
    !isNonNegSafeInt(value.offset) ||
    !isNonNegSafeInt(value.lineIndex) ||
    typeof value.fallbackId !== 'string'
  ) {
    throw new Error('Invalid Rust OMP history event.')
  }
  return {
    offset: value.offset,
    lineIndex: value.lineIndex,
    fallbackId: value.fallbackId,
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust omp-history emits canonical NativeChatMessage JSON.
    ...(value.message !== undefined ? { message: value.message as NativeChatMessage } : {}),
    ...(typeof value.line === 'string' ? { line: value.line } : {})
  }
}

export async function streamOmpTranscriptViaRust(
  config: { filePath: string; emitLine?: boolean },
  chunks: AsyncIterable<Buffer | string>,
  onEvent: (event: OmpRustHistoryEvent) => void,
  signal?: AbortSignal,
  spawnProcess?: PipedProcessSpawner
): Promise<number> {
  return streamJsonlHistoryViaRust(
    {
      subcommand: 'omp-history',
      commandPrefix: 'omp',
      batchKind: 'ompBatch',
      errorKind: 'ompError',
      doneKind: 'ompHistoryDone',
      label: 'tavro-rust OMP history',
      startPayload: {
        filePath: config.filePath,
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
