import { parseJsonObject } from '../../../ai-vault/parsing/session-json-object'
import { sessionIdFromFileName } from '../../../ai-vault/parsing/session-scanner-accumulator'
import { codexHistorySources, codexPhysicalRolloutId } from './codex-rollout-history-source'
import { readCodexRolloutBytes } from './codex-rollout-history-stream'
import { createRustCodexHistory, type CodexHistoryPosition } from './rust-codex-history'
import { transcriptFallbackId } from '../../transcript-streaming/transcript-fallback-id'

type HistorySegment = {
  path: string
  rolloutId: string
  headerDigest: string | null
  paginated: boolean
  start: number
  end?: CodexHistoryPosition
}

export type CodexHistoryRecord = {
  record: Record<string, unknown> | null
  segmentId: string
  paginated: boolean
  ordinal: number
  offset: number
  selected: boolean
  recordId: string
}

/** Resolve physical prefixes only; logical fork parents can describe standalone copied files. */
export async function readCodexLocalHistory(input: {
  filePath: string
  roots?: readonly string[]
  signal?: AbortSignal
  mode?: 'import' | 'fork'
  visitRecord?: (record: CodexHistoryRecord) => void
  visit: (
    line: string,
    fallbackId: string,
    selected: boolean,
    recordId?: string,
    lineIndex?: number
  ) => void
}): Promise<number> {
  const sources = await codexHistorySources(input.filePath, input.roots)
  const rust = createRustCodexHistory(input.signal)
  const mode =
    input.mode === 'import' && !input.visitRecord
      ? 'fork'
      : (input.mode ?? (input.visitRecord ? 'import' : 'fork'))
  try {
    const seen = new Set<string>()
    const segments: HistorySegment[] = []
    let path = sources.path
    let end: CodexHistoryPosition | undefined
    for (;;) {
      input.signal?.throwIfAborted()
      const rolloutId = codexPhysicalRolloutId(path) ?? sessionIdFromFileName(path)
      if (seen.has(path) || seen.has(rolloutId)) {
        throw new Error('The conversation history lineage is invalid.')
      }
      seen.add(path)
      seen.add(rolloutId)
      if (end && rolloutId !== end.thread_id.toLowerCase()) {
        throw new Error('The conversation history source identity is invalid.')
      }
      const header = await rust.inspectHeader(
        readCodexRolloutBytes(path, end?.end_byte_offset),
        end !== undefined
      )
      segments.push({
        path,
        rolloutId,
        headerDigest: header.headerDigest,
        paginated: header.paginated,
        start: header.base?.end_ordinal_exclusive ?? 0,
        end
      })
      if (!header.base) {
        break
      }
      path = await sources.resolve(header.base.thread_id)
      end = header.base
    }

    for (const segment of segments.toReversed()) {
      input.signal?.throwIfAborted()
      const selected = segment.end === undefined
      await rust.streamSegment(
        {
          rolloutId: segment.rolloutId,
          paginated: segment.paginated,
          startOrdinal: segment.start,
          endOrdinalExclusive: segment.end?.end_ordinal_exclusive ?? null,
          endByteOffset: segment.end?.end_byte_offset ?? null,
          headerDigest: segment.headerDigest,
          selected,
          mode
        },
        readCodexRolloutBytes(segment.path, segment.end?.end_byte_offset),
        (event) => {
          if (event.emitRecord && input.visitRecord) {
            input.visitRecord({
              record: parseJsonObject(event.line),
              segmentId: segment.rolloutId,
              paginated: segment.paginated,
              ordinal: event.ordinal,
              offset: event.offset,
              selected,
              recordId: event.recordId
            })
          }
          if (event.emitVisit) {
            input.visit(
              event.line,
              transcriptFallbackId(segment.path, event.offset),
              selected,
              segment.paginated ? event.recordId : undefined,
              event.visitIndex ?? undefined
            )
          }
        }
      )
    }

    return await rust.finish()
  } finally {
    await rust.close()
  }
}
