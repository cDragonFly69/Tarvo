import type {
  ClaudeUsageAttributedTurn,
  ClaudeUsageParseResumeState,
  ClaudeUsagePersistedFile
} from './types'

export type RustClaudeProjection = Pick<
  ClaudeUsagePersistedFile,
  'sessions' | 'dailyAggregates' | 'ownedDedupeKeys' | 'hasDeferredClaims'
> &
  Pick<ClaudeUsageParseResumeState, 'ownedTokenMaxima' | 'projections' | 'encounterOrder'>

function record(value: unknown): asserts value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Invalid Rust Claude projection object.')
  }
}

function rows(value: unknown): asserts value is unknown[] {
  if (!Array.isArray(value)) {
    throw new Error('Invalid Rust Claude projection rows.')
  }
}

function strings(value: unknown): asserts value is string[] {
  rows(value)
  if (value.some((entry) => typeof entry !== 'string')) {
    throw new Error('Invalid Rust Claude projection strings.')
  }
}

function fields(row: Record<string, unknown>, required: string[], nullable: string[] = []): void {
  for (const key of required) {
    if (typeof row[key] !== 'string') {
      throw new Error('Invalid Rust Claude projection text.')
    }
  }
  for (const key of nullable) {
    if (row[key] !== null && typeof row[key] !== 'string') {
      throw new Error('Invalid Rust Claude projection nullable text.')
    }
  }
}

const TOKEN_FIELDS = [
  'inputTokens',
  'outputTokens',
  'cacheReadTokens',
  'cacheWriteTokens',
  'cacheWrite1hTokens'
]
const TOTAL_FIELDS = [
  'totalInputTokens',
  'totalOutputTokens',
  'totalCacheReadTokens',
  'totalCacheWriteTokens',
  'totalCacheWrite1hTokens'
]

function numbers(row: Record<string, unknown>, keys: string[], counts = false): void {
  for (const key of keys) {
    const value = row[key]
    if (
      typeof value !== 'number' ||
      !Number.isFinite(value) ||
      (counts && (!Number.isSafeInteger(value) || value < 0))
    ) {
      throw new Error('Invalid Rust Claude projection number.')
    }
  }
}

function billable(row: Record<string, unknown>): void {
  numbers(row, TOKEN_FIELDS)
  if (row.longContext !== undefined) {
    record(row.longContext)
    numbers(row.longContext, TOKEN_FIELDS)
  }
}

function finite(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error('Invalid Rust Claude retained token count.')
  }
  return value
}

function retainedEvent(value: unknown, sessionId: unknown): ClaudeUsageAttributedTurn {
  rows(value)
  const [
    timestamp,
    model,
    cwd,
    gitBranch,
    dedupeKey,
    input,
    output,
    read,
    write,
    write1h,
    day,
    projectKey,
    projectLabel,
    repoId,
    worktreeId
  ] = value
  if (
    value.length !== 15 ||
    typeof sessionId !== 'string' ||
    typeof timestamp !== 'string' ||
    typeof day !== 'string' ||
    typeof projectKey !== 'string' ||
    typeof projectLabel !== 'string' ||
    !(model === null || typeof model === 'string') ||
    !(cwd === null || typeof cwd === 'string') ||
    !(gitBranch === null || typeof gitBranch === 'string') ||
    !(dedupeKey === null || typeof dedupeKey === 'string') ||
    !(repoId === null || typeof repoId === 'string') ||
    !(worktreeId === null || typeof worktreeId === 'string')
  ) {
    throw new Error('Invalid Rust Claude retained event.')
  }
  return {
    sessionId,
    timestamp,
    model,
    cwd,
    gitBranch,
    dedupeKey,
    inputTokens: finite(input),
    outputTokens: finite(output),
    cacheReadTokens: finite(read),
    cacheWriteTokens: finite(write),
    cacheWrite1hTokens: finite(write1h),
    day,
    projectKey,
    projectLabel,
    repoId,
    worktreeId
  }
}

function assertProjection(value: unknown): asserts value is RustClaudeProjection {
  record(value)
  strings(value.ownedDedupeKeys)
  rows(value.ownedTokenMaxima)
  rows(value.projections)
  rows(value.encounterOrder)
  rows(value.sessions)
  rows(value.dailyAggregates)
  if (
    typeof value.hasDeferredClaims !== 'boolean' ||
    value.ownedDedupeKeys.length !== value.ownedTokenMaxima.length
  ) {
    throw new Error('Invalid Rust Claude ownership checkpoint.')
  }
  for (const maxima of value.ownedTokenMaxima) {
    rows(maxima)
    if (
      maxima.length !== 6 ||
      maxima.slice(0, 5).some((n) => typeof n !== 'number' || !Number.isFinite(n)) ||
      (maxima[5] !== null &&
        (typeof maxima[5] !== 'number' ||
          !Number.isSafeInteger(maxima[5]) ||
          maxima[5] < 0 ||
          maxima[5] >= value.projections.length))
    ) {
      throw new Error('Invalid Rust Claude token checkpoint.')
    }
  }
  for (const route of value.projections) {
    record(route)
    fields(route, ['sessionId', 'day', 'projectKey'], ['model'])
  }
  for (const entry of value.encounterOrder) {
    record(entry)
    fields(entry, ['sessionId'])
    strings(entry.projectKeys)
  }
  assertRustClaudeRollups(value)
}

export function assertRustClaudeRollups(
  value: unknown
): asserts value is Pick<ClaudeUsagePersistedFile, 'sessions' | 'dailyAggregates'> {
  record(value)
  rows(value.sessions)
  rows(value.dailyAggregates)
  for (const session of value.sessions) {
    record(session)
    fields(
      session,
      ['sessionId', 'firstTimestamp', 'lastTimestamp'],
      ['model', 'lastCwd', 'lastGitBranch', 'primaryWorktreeId', 'primaryRepoId']
    )
    numbers(session, TOTAL_FIELDS)
    numbers(session, ['turnCount'], true)
    rows(session.locationBreakdown)
    for (const location of session.locationBreakdown) {
      record(location)
      fields(location, ['locationKey', 'projectLabel'], ['repoId', 'worktreeId'])
      numbers(location, ['turnCount'], true)
      billable(location)
    }
    if (session.usageEvents !== undefined) {
      rows(session.usageEvents)
      session.usageEvents = session.usageEvents.map((event) =>
        retainedEvent(event, session.sessionId)
      )
    }
  }
  assertRustClaudeDaily(value.dailyAggregates)
}

export function assertRustClaudeDaily(
  value: unknown
): asserts value is ClaudeUsagePersistedFile['dailyAggregates'] {
  rows(value)
  for (const day of value) {
    record(day)
    fields(day, ['day', 'projectKey', 'projectLabel'], ['model', 'repoId', 'worktreeId'])
    numbers(day, ['turnCount', 'zeroCacheReadTurnCount'], true)
    billable(day)
  }
}

export function decodeRustClaudeProjection(raw: string): RustClaudeProjection {
  const value: unknown = JSON.parse(raw)
  assertProjection(value)
  return value
}
