import { decodeClaudeTranscriptLine } from '../../transcript-decoding/transcript-line-decoders-claude'
import { decodeCodexTranscriptLine } from '../../transcript-decoding/transcript-line-decoders-codex'
import { decodeGrokTranscriptLine } from '../../transcript-decoding/transcript-line-decoders-grok'
import { decodeOmpTranscriptLine } from '../../transcript-decoding/transcript-line-decoders-omp'
import { createReadStream } from 'node:fs'
import { decodeTranscriptStream } from '../../transcript-streaming/transcript-stream-lines'
import {
  readCodexLocalHistory,
  type CodexHistoryRecord
} from '../../transcript-history/codex/codex-local-history'
import {
  readProviderLocalHistory,
  type ProviderHistorySummary,
  type ProviderRustHistoryEvent,
  type RustJsonlHistoryProvider
} from '../../transcript-history/provider/rust-provider-history'

export async function readLegacyImportTranscript(
  input: {
    filePath: string
    codex: boolean
    provider?: RustJsonlHistoryProvider
    roots?: readonly string[]
    drain?: () => Promise<void>
    signal?: AbortSignal
  },
  visit: (
    line: string,
    fallbackId: string,
    recordId?: string,
    selected?: boolean,
    lineIndex?: number,
    providerEvent?: ProviderRustHistoryEvent
  ) => null,
  visitRecord?: (record: CodexHistoryRecord) => void
): Promise<{ consumedBytes: number; providerSummary?: ProviderHistorySummary }> {
  if (input.codex) {
    return {
      consumedBytes: await readCodexLocalHistory({
        ...input,
        mode: 'import',
        visitRecord,
        visit: (line, fallbackId, selected, recordId, lineIndex) =>
          visit(line, fallbackId, recordId, selected, lineIndex)
      })
    }
  }
  if (input.provider) {
    const summary = await readProviderLocalHistory({
      provider: input.provider,
      filePath: input.filePath,
      signal: input.signal,
      visit: (event, fallbackId) =>
        visit(event.line, fallbackId, event.recordId ?? undefined, true, event.lineIndex, event)
    })
    return { consumedBytes: summary.consumedBytes, providerSummary: summary }
  }
  return decodeTranscriptStream(
    createReadStream(input.filePath),
    input.filePath,
    0,
    visit,
    true,
    16 * 1024 * 1024,
    false,
    input.drain
  )
}

export const TRANSCRIPT_DECODERS = {
  claude: decodeClaudeTranscriptLine,
  codex: (line: string, fallbackId: string) =>
    decodeCodexTranscriptLine(line, fallbackId, { historyImport: true }),
  grok: decodeGrokTranscriptLine,
  omp: decodeOmpTranscriptLine
} as const
