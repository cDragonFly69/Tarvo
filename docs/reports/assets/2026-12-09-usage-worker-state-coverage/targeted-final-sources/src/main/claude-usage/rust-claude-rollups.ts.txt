import { createRustUsageProcess } from '../usage/rollups/rust-usage-process'
import { MAX_EVENT_BYTES } from '../usage/rollups/rust-usage-frames'
import { decodeRustClaudeRollups } from './rust-claude-rollup-output'
import type { ClaudeUsageDailyAggregate, ClaudeUsagePersistedFile } from './types'

export type ClaudeRollups = Pick<ClaudeUsagePersistedFile, 'sessions' | 'dailyAggregates'>
export type ClaudeReportRollups = ClaudeRollups & { hourlyAggregates: ClaudeUsageDailyAggregate[] }
const BATCH_BYTES = 64 * 1024
const MAX_INPUT_BYTES = 256 * 1024 * 1024

export async function runClaudeRollups(
  frames: Iterable<object>,
  projection: 'retained' | 'sessions' | 'daily',
  merge = false
): Promise<ClaudeReportRollups> {
  const runtime = createRustUsageProcess({
    args: () => [
      'claude-rollups',
      `--projection=${projection}`,
      `--locale=${Intl.Collator().resolvedOptions().locale}`,
      ...(merge ? ['--merge'] : [])
    ],
    label: 'tavro-rust Claude rollups',
    emptyResult: () => ({ sessions: [], dailyAggregates: [], hourlyAggregates: [] }),
    decodeBytes: decodeRustClaudeRollups
  })
  let batch: string[] = []
  let bytes = 0
  let total = 0
  try {
    for (const frame of frames) {
      const line = Buffer.isBuffer(frame) ? frame : `${JSON.stringify(frame)}\n`
      const size = Buffer.byteLength(line)
      total += size
      if (size > MAX_EVENT_BYTES || total > MAX_INPUT_BYTES) {
        throw new Error('Claude rollups exceed the 8 MiB frame or 256 MiB input limit.')
      }
      if (Buffer.isBuffer(line)) {
        await runtime.write(line)
        continue
      }
      if (bytes > 0 && bytes + size > BATCH_BYTES) {
        await runtime.write(batch.join(''))
        batch = []
        bytes = 0
      }
      batch.push(line)
      bytes += size
    }
    if (bytes) {
      await runtime.write(batch.join(''))
    }
    return await runtime.finalize()
  } finally {
    await runtime.abort()
  }
}
