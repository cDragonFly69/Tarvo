/** Turn-seconds fallback for a trailing run's recorded summary. */
export function nativeChatToolRunTurnSeconds({
  turnWorkedSeconds,
  turnStartedAt,
  turnEndedAt
}: {
  turnWorkedSeconds?: number | null
  turnStartedAt?: number | null
  turnEndedAt?: number | null
}): number | null {
  if (typeof turnWorkedSeconds === 'number' && Number.isFinite(turnWorkedSeconds)) {
    return Math.max(0, turnWorkedSeconds)
  }
  return turnStartedAt != null &&
    turnEndedAt != null &&
    Number.isFinite(turnStartedAt) &&
    Number.isFinite(turnEndedAt) &&
    turnEndedAt >= turnStartedAt
    ? Math.floor((turnEndedAt - turnStartedAt) / 1000)
    : null
}

/** This segment's own whole-second duration from its start and completion stamps. */
export function nativeChatToolRunSegmentSeconds(
  startedAt: number | null | undefined,
  completedAt: number | null | undefined
): number | null {
  return startedAt != null &&
    completedAt != null &&
    Number.isFinite(startedAt) &&
    Number.isFinite(completedAt) &&
    completedAt > startedAt
    ? Math.max(1, Math.floor((completedAt - startedAt) / 1000))
    : null
}

/** Thoughts among a run's calls, used for labels and step counts. */
export function nativeChatToolRunAsideCount(
  asides:
    | {
        before: ReadonlyMap<unknown, readonly unknown[]>
        after: readonly unknown[]
      }
    | null
    | undefined
): number {
  if (!asides) {
    return 0
  }
  let count = asides.after.length
  for (const list of asides.before.values()) {
    count += list.length
  }
  return count
}
