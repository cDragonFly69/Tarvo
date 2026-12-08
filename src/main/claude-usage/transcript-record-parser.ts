import { basename } from 'node:path'
import { readJsonlFileSnapshot } from '../usage/source-input/jsonl/jsonl-file-snapshot'
import type { ClaudeUsageParseResumeState, ClaudeUsageProcessedFile } from './types'
import { readJsonlChunksFromOffset } from '../usage/source-input/jsonl/jsonl-line-offsets'
import {
  createRustClaudeProjection,
  type RustClaudeProjectionInput
} from './rust-claude-projection'
import {
  buildJsonlFileCheckpoint,
  jsonlPhysicalFileId,
  openJsonlFileReader,
  resolveJsonlFileCheckpoint,
  validateJsonlFileReader,
  type JsonlFileCheckpoint
} from '../usage/source-input/jsonl/jsonl-file-checkpoint'

export type ClaudeUsageScanFile = {
  processedFile: ClaudeUsageProcessedFile
  input: RustClaudeProjectionInput
  projection: ReturnType<typeof createRustClaudeProjection>
  resumed: boolean
  checkpoint: JsonlFileCheckpoint | null
  committedLineCount: number
}

export async function readClaudeUsageScanFile(
  filePath: string,
  resume?: ClaudeUsageParseResumeState | null
): Promise<ClaudeUsageScanFile> {
  let candidate = resume
  while (true) {
    const reader = await openJsonlFileReader(filePath)
    let parser: ReturnType<typeof createRustClaudeProjection> | undefined
    let transferred = false
    try {
      const verifiedResume =
        candidate && (await resolveJsonlFileCheckpoint(filePath, candidate, reader))
      const startOffset = verifiedResume?.parsedBytes ?? 0
      const previousLines = verifiedResume && candidate ? candidate.lineCount : 0
      parser = createRustClaudeProjection(
        basename(filePath, '.jsonl'),
        reader.stats.size - startOffset
      )
      for await (const chunk of readJsonlChunksFromOffset(filePath, startOffset, reader)) {
        await parser.write(chunk)
      }
      if (reader.streamBytes !== reader.stats.size - startOffset) {
        await validateJsonlFileReader(reader, verifiedResume)
        candidate = null
        continue
      }
      const parsed = await parser.prepare()
      if (parsed.bytesRead !== reader.streamBytes) {
        throw new Error('Rust Claude parser did not consume the full snapshot range.')
      }
      const { partialTailProducedTurn } = parsed
      const lineCount = previousLines + parsed.lineCount
      const committedLineCount = previousLines + parsed.committedLineCount
      const parsedBytes = startOffset + parsed.parsedBytes
      const checkpoint = partialTailProducedTurn
        ? null
        : await buildJsonlFileCheckpoint(filePath, parsedBytes, null, reader)
      if (!(await validateJsonlFileReader(reader, verifiedResume))) {
        candidate = null
        continue
      }
      await reader.handle.close()
      transferred = true
      return {
        processedFile: {
          path: filePath,
          mtimeMs: reader.stats.mtimeMs,
          size: reader.stats.size,
          lineCount,
          physicalFileId: jsonlPhysicalFileId(reader.stats),
          ctimeMs: reader.stats.ctimeMs
        },
        input: parsed,
        projection: parser,
        resumed: Boolean(verifiedResume),
        checkpoint,
        committedLineCount
      }
    } finally {
      if (!transferred) {
        try {
          await parser?.abort()
        } finally {
          await reader.handle.close()
        }
      }
    }
  }
}

export async function getClaudeUsageProcessedFileStat(
  filePath: string
): Promise<Omit<ClaudeUsageProcessedFile, 'lineCount'> & { physicalFileId: string | null }> {
  const fileStat = await readJsonlFileSnapshot(filePath)
  return {
    path: filePath,
    mtimeMs: fileStat.mtimeMs,
    size: fileStat.size,
    physicalFileId: jsonlPhysicalFileId(fileStat),
    ctimeMs: fileStat.ctimeMs
  }
}
