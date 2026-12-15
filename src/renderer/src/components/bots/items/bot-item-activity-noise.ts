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
  if (to === 'waiting' || to === 'done' || to === 'canceled' || to === 'needs_you') {
    return false
  }
  const note = typeof entry.event.data.note === 'string' ? entry.event.data.note.trim() : ''
  if (!note) {
    return false
  }
  return NON_FATAL_SETUP_NOISE_PATTERNS.some((pattern) => pattern.test(note))
}

export type SetupEntry = Exclude<BotItemActivityEntry, { kind: 'comment' }>

export type ActivityTimelineSegment =
  | { kind: 'entry'; entry: BotItemActivityEntry }
  | { kind: 'noise-group'; key: string; entries: readonly SetupEntry[] }

function isSetup(entry: SetupEntry): boolean {
  if (entry.kind === 'worker') {
    return entry.phase === 'started'
  }
  const { kind, data } = entry.event
  if (kind === 'made') {
    return data.status !== 'needs_you' && data.status !== 'waiting'
  }
  if (
    kind !== 'status' ||
    data.from === 'needs_you' ||
    data.from === 'waiting' ||
    data.from === 'done' ||
    data.from === 'canceled'
  ) {
    return false
  }
  if (isNoisySystemStatusEntry(entry)) {
    return true
  }
  if (data.to !== 'working' && data.to !== 'planned') {
    return false
  }
  return !data.note
}

export function partitionActivityEntriesWithNoiseFolding(
  entries: readonly BotItemActivityEntry[]
): ActivityTimelineSegment[] {
  const segments: ActivityTimelineSegment[] = []
  let setup: SetupEntry[] = []
  const flush = (): void => {
    const first = setup[0]
    if (!first) {
      return
    }
    if (setup.length === 1 && !isNoisySystemStatusEntry(first)) {
      segments.push({ kind: 'entry', entry: first })
    } else {
      segments.push({ kind: 'noise-group', key: `noise:${first.key}`, entries: setup })
    }
    setup = []
  }
  for (const entry of entries) {
    if (entry.kind !== 'comment' && isSetup(entry)) {
      setup.push(entry)
    } else {
      flush()
      segments.push({ kind: 'entry', entry })
    }
  }
  flush()
  return segments
}
