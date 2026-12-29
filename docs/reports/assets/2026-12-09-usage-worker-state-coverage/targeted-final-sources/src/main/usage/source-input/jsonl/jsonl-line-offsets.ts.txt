/** Resume after complete JSONL lines using raw byte offsets; readline hides terminators and would miscount CRLF transcripts. */
import { createReadStream } from 'node:fs'
import { isResumablePrefixLength, type JsonlFileReader } from './jsonl-file-checkpoint'
import { readJsonlSnapshotRange, releaseJsonlReadStream } from './jsonl-file-snapshot'

const LINE_FEED = 0x0a
const CARRIAGE_RETURN = 0x0d

export type JsonlLineAtOffset = {
  line: string
  /** Absolute byte offset just past this line, terminator included. */
  endOffset: number
  /** False when the file ended before a newline; the line may still grow. */
  terminated: boolean
}

function decodeLine(pieces: Buffer[]): string {
  const raw = pieces.length === 1 ? pieces[0] : Buffer.concat(pieces)
  const end = raw.at(-1) === CARRIAGE_RETURN ? raw.length - 1 : raw.length
  return raw.toString('utf-8', 0, end)
}

export type JsonlRawLineAtOffset = Omit<JsonlLineAtOffset, 'line'> & { raw: Buffer }

async function* readJsonlChunks(
  filePath: string,
  startOffset: number,
  reader?: Pick<JsonlFileReader, 'handle' | 'stats'>
): AsyncGenerator<Buffer> {
  if (reader && !isResumablePrefixLength(reader.stats.size)) {
    // Tiny snapshots avoid stream setup while keeping the same pinned-range proof.
    const chunk = await readJsonlSnapshotRange(
      filePath,
      reader.handle,
      reader.stats,
      startOffset,
      reader.stats.size
    )
    if (chunk) {
      yield chunk
    }
    return
  }
  const stream = reader
    ? reader.handle.createReadStream({
        start: startOffset,
        end: reader.stats.size - 1,
        autoClose: false
      })
    : createReadStream(filePath, { start: startOffset })
  try {
    for await (const chunk of stream) {
      yield Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    }
  } finally {
    if (!reader) {
      await releaseJsonlReadStream(stream)
    }
  }
}

export async function* readJsonlLinesFromOffset(
  filePath: string,
  startOffset: number,
  reader?: Pick<JsonlFileReader, 'handle' | 'stats'> & {
    onChunk?: JsonlFileReader['onChunk']
    prepareRead?: JsonlFileReader['prepareRead']
  },
  maxLineBytes = Number.POSITIVE_INFINITY
): AsyncGenerator<JsonlLineAtOffset> {
  for await (const rows of readJsonlRawBatchesFromOffset(
    filePath,
    startOffset,
    reader,
    maxLineBytes
  )) {
    for (const { raw, endOffset, terminated } of rows) {
      yield { line: decodeLine([raw]), endOffset, terminated }
    }
  }
}

export async function* readJsonlRawBatchesFromOffset(
  filePath: string,
  startOffset: number,
  reader?: Pick<JsonlFileReader, 'handle' | 'stats'> & {
    onChunk?: JsonlFileReader['onChunk']
    prepareRead?: JsonlFileReader['prepareRead']
  },
  maxLineBytes = Number.POSITIVE_INFINITY
): AsyncGenerator<JsonlRawLineAtOffset[]> {
  const pending: Buffer[] = []
  let pendingBytes = 0
  let endOffset = startOffset

  for await (const chunk of readJsonlChunksFromOffset(filePath, startOffset, reader)) {
    const rows: JsonlRawLineAtOffset[] = []
    let searchFrom = 0
    for (;;) {
      const lineFeedIndex = chunk.indexOf(LINE_FEED, searchFrom)
      if (lineFeedIndex === -1) {
        break
      }
      const segment = chunk.subarray(searchFrom, lineFeedIndex)
      pending.push(segment)
      pendingBytes += segment.length
      if (pendingBytes + 1 > maxLineBytes) {
        throw new Error(`JSONL row exceeds the ${maxLineBytes} byte limit.`)
      }
      endOffset += pendingBytes + 1
      const raw = pending.length === 1 ? pending[0] : Buffer.concat(pending)
      pending.length = 0
      pendingBytes = 0
      searchFrom = lineFeedIndex + 1
      rows.push({ raw, endOffset, terminated: true })
    }
    if (searchFrom < chunk.length) {
      const remainder = chunk.subarray(searchFrom)
      pending.push(remainder)
      pendingBytes += remainder.length
      if (pendingBytes + 1 > maxLineBytes) {
        throw new Error(`JSONL row exceeds the ${maxLineBytes} byte limit.`)
      }
    }
    if (rows.length > 0) {
      yield rows
    }
  }

  if (pendingBytes > 0) {
    yield [
      {
        raw: pending.length === 1 ? pending[0] : Buffer.concat(pending),
        endOffset: endOffset + pendingBytes,
        terminated: false
      }
    ]
  }
}

export async function* readJsonlChunksFromOffset(
  filePath: string,
  startOffset: number,
  reader?: Pick<JsonlFileReader, 'handle' | 'stats'> & {
    onChunk?: JsonlFileReader['onChunk']
    prepareRead?: JsonlFileReader['prepareRead']
  }
): AsyncGenerator<Buffer> {
  await reader?.prepareRead?.(startOffset)
  if (reader && reader.stats.size <= startOffset) {
    return
  }
  for await (const chunk of readJsonlChunks(filePath, startOffset, reader)) {
    reader?.onChunk?.(chunk)
    yield chunk
  }
}
