import type { ClaudeUsageAttributedTurn, ClaudeUsageTokenTotals } from './types'

export function claudeTokenFrame(v: ClaudeUsageTokenTotals): number[] {
  return [
    v.inputTokens,
    v.outputTokens,
    v.cacheReadTokens,
    v.cacheWriteTokens,
    v.cacheWrite1hTokens
  ]
}

export function claudeTurnFrame(
  v: ClaudeUsageAttributedTurn,
  threshold: number | null,
  day: string,
  hour: string | null
): object {
  return {
    turn: [
      [
        v.sessionId,
        v.timestamp,
        v.model,
        v.cwd,
        v.gitBranch,
        v.dedupeKey ?? null,
        v.day,
        v.projectKey,
        v.projectLabel,
        v.repoId,
        v.worktreeId,
        claudeTokenFrame(v)
      ],
      threshold,
      day === v.day ? null : day,
      hour
    ]
  }
}
