import type { UsageEventAttribution } from '../worktree-attribution/usage-event-attribution'
import type { CodexUsageParseContext } from '../../codex-usage/types'
import type { MuseUsageParseContext } from '../../muse-usage/types'

export type RawUsageParseContext = CodexUsageParseContext | MuseUsageParseContext

export const MAX_EVENT_BYTES = 8 * 1024 * 1024

export function rawUsageBatchFrames(
  provider: string,
  lines: readonly Buffer[],
  context: RawUsageParseContext,
  partialTail: boolean
): readonly (string | Buffer)[] {
  if (lines.length === 0 || lines.length > 2048 || lines.some((line) => line.includes(10))) {
    throw new Error('Rust usage batch requires 1..2048 JSONL rows without embedded newlines.')
  }
  const header = `@${provider} ${JSON.stringify({ context, count: lines.length, partialTail })}\n`
  const newline = Buffer.from('\n')
  const body = Buffer.concat(lines.flatMap((line) => [line, newline]))
  if (Buffer.byteLength(header) > MAX_EVENT_BYTES || body.length > MAX_EVENT_BYTES) {
    throw new Error('Rust usage batch exceeds 8 MiB.')
  }
  return [header, body]
}

export function* usageAttributionFrames(
  attributions: readonly (UsageEventAttribution & { index: number })[]
): Generator<string> {
  let frames: string[] = []
  let bytes = 0
  for (const { index, day, projectKey, projectLabel, repoId, worktreeId } of attributions) {
    const frame = `@attribute ${JSON.stringify({ index, day, projectKey, projectLabel, repoId, worktreeId })}\n`
    const size = Buffer.byteLength(frame)
    if (bytes > 0 && bytes + size > MAX_EVENT_BYTES) {
      yield frames.join('')
      frames = []
      bytes = 0
    }
    frames.push(frame)
    bytes += size
  }
  if (frames.length > 0) {
    yield frames.join('')
  }
}
