import type { JsonlRawLineAtOffset } from './jsonl-line-offsets'

const MAX_BATCH_LINES = 2048
const BATCH_TARGET_BYTES = 2 * 1024 * 1024
export const MAX_RAW_USAGE_LINE_BYTES = 8 * 1024 * 1024

export async function* batchRawUsageLines(
  lines: AsyncIterable<JsonlRawLineAtOffset[]>,
  targetBytes = BATCH_TARGET_BYTES
): AsyncGenerator<JsonlRawLineAtOffset[]> {
  let batch: JsonlRawLineAtOffset[] = []
  let bytes = 0
  for await (const rows of lines) {
    for (const row of rows) {
      const size = row.raw.length + 1
      if (size > MAX_RAW_USAGE_LINE_BYTES) {
        throw new Error('Raw usage JSONL row exceeds 8 MiB.')
      }
      if (batch.length > 0 && (batch.length >= MAX_BATCH_LINES || bytes + size > targetBytes)) {
        yield batch
        batch = []
        bytes = 0
      }
      batch.push(row)
      bytes += size
    }
  }
  if (batch.length > 0) {
    yield batch
  }
}
