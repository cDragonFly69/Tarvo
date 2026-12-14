import type { BotItemActivityEntry } from '../../../../../shared/bots/bot-item-activity'

const NON_FATAL_SETUP_NOISE_PATTERNS: readonly RegExp[] = [
  /setup failed for worker\s+ctx_/i,
  /setup script\s+(failed|warning|skipped)/i,
  /worktree setup failed/i,
  /setup hook\s+(failed|exited)/i
]

/**
 * Identifies non-fatal low-level script/bootstrap noise status events (such as
 * `Setup failed for worker ctx_...`) that clutter the work-group activity timeline.
 * Never folds human comments, questions, approvals, `done`/`canceled` closures, or `needs_you`.
 */
export function isNoisySystemStatusEntry(entry: BotItemActivityEntry): boolean {
  if (entry.kind !== 'event' || entry.event.kind !== 'status') {
    return false
  }
  const to = entry.event.data.to
  if (to === 'done' || to === 'canceled' || to === 'needs_you') {
    return false
  }
  const note = typeof entry.event.data.note === 'string' ? entry.event.data.note.trim() : ''
  if (!note) {
    return false
  }
  return NON_FATAL_SETUP_NOISE_PATTERNS.some((pattern) => pattern.test(note))
}

export type ActivityTimelineSegment =
  | { kind: 'entry'; entry: BotItemActivityEntry }
  | {
      kind: 'noise-group'
      key: string
      entries: readonly Extract<BotItemActivityEntry, { kind: 'event' }>[]
    }

/**
 * Partitions activity timeline entries so consecutive non-fatal setup/script noise events
 * collapse into a single quiet disclosure row without disturbing comments or real milestones.
 */
export function partitionActivityEntriesWithNoiseFolding(
  entries: readonly BotItemActivityEntry[]
): ActivityTimelineSegment[] {
  const segments: ActivityTimelineSegment[] = []
  let noiseBuffer: Extract<BotItemActivityEntry, { kind: 'event' }>[] = []

  const flushNoise = (): void => {
    if (noiseBuffer.length === 0) {
      return
    }
    segments.push({
      kind: 'noise-group',
      key: `noise:${noiseBuffer[0]!.key}`,
      entries: noiseBuffer
    })
    noiseBuffer = []
  }

  for (const entry of entries) {
    if (isNoisySystemStatusEntry(entry) && entry.kind === 'event') {
      noiseBuffer.push(entry)
      continue
    }
    flushNoise()
    segments.push({ kind: 'entry', entry })
  }
  flushNoise()

  return segments
}
