import type { UsageLogEntry } from '../../shared/agent-usage/analytics/usage-log-types'
import type { AntigravityUsageRecord, UsageCandidate } from './antigravity-model-ids'
import type { AntigravityDatabaseData, AntigravityUsageFile } from './antigravity-usage-cache'

export type AntigravityExternalReadOutcome = {
  readonly index: number
  readonly ok: boolean
  readonly data?: AntigravityDatabaseData
}

export type AntigravityExternalRustResult = {
  readonly readResults: readonly AntigravityExternalReadOutcome[]
  readonly files: readonly AntigravityUsageFile[]
}

export type AntigravityJournalRustSession = {
  readonly sessionId: string
  readonly stamp: string
  readonly events: UsageLogEntry[]
}

export type AntigravityJournalRustResult = {
  readonly sessionOrder: readonly string[]
  readonly updatedSessions: readonly AntigravityJournalRustSession[]
  readonly reusedSessionIds: readonly string[]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function isNonNegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function parseRecord(value: unknown): AntigravityUsageRecord {
  if (!Array.isArray(value) || value.length !== 13) {
    throw new Error('Invalid Rust Antigravity usage record.')
  }
  const [
    provider,
    sessionId,
    timestampMs,
    model,
    rateModel,
    uncachedInputTokens,
    cachedInputTokens,
    cacheCreationTokens,
    outputTokens,
    reasoningTokens,
    reportedCostUsd,
    speed,
    dedupeKey
  ]: unknown[] = value
  if (
    provider !== 'antigravity' ||
    typeof sessionId !== 'string' ||
    !isFiniteNumber(timestampMs) ||
    typeof model !== 'string' ||
    !(rateModel === null || typeof rateModel === 'string') ||
    !isNonNegativeInt(uncachedInputTokens) ||
    !isNonNegativeInt(cachedInputTokens) ||
    !isNonNegativeInt(cacheCreationTokens) ||
    !isNonNegativeInt(outputTokens) ||
    !isNonNegativeInt(reasoningTokens) ||
    !(reportedCostUsd === null || isFiniteNumber(reportedCostUsd)) ||
    speed !== 'standard' ||
    !(dedupeKey === null || typeof dedupeKey === 'string')
  ) {
    throw new Error('Invalid Rust Antigravity usage record.')
  }
  const record: Omit<AntigravityUsageRecord, 'rateModel'> & { rateModel?: string } = {
    provider: 'antigravity',
    sessionId,
    timestampMs,
    model,
    totals: {
      uncachedInputTokens,
      cachedInputTokens,
      cacheCreationTokens,
      outputTokens,
      reasoningTokens
    },
    reportedCostUsd,
    speed: 'standard',
    dedupeKey
  }
  if (rateModel !== null) {
    record.rateModel = rateModel
  }
  return record
}

function parseCandidate(value: unknown): UsageCandidate {
  if (!Array.isArray(value) || value.length !== 5) {
    throw new Error('Invalid Rust Antigravity usage candidate.')
  }
  const [record, modelId, modelQuality, keys, timestampQuality]: unknown[] = value
  if (
    !isNonNegativeInt(modelId) ||
    !isNonNegativeInt(modelQuality) ||
    !isNonNegativeInt(timestampQuality) ||
    !Array.isArray(keys) ||
    !keys.every((key): key is string => typeof key === 'string')
  ) {
    throw new Error('Invalid Rust Antigravity usage candidate.')
  }
  return {
    record: parseRecord(record),
    modelId,
    modelQuality,
    keys,
    timestampQuality
  }
}

function parseDatabaseData(value: unknown): AntigravityDatabaseData {
  if (value === null) {
    return null
  }
  if (!isRecord(value) || !Array.isArray(value.candidates) || !Array.isArray(value.models)) {
    throw new Error('Invalid Rust Antigravity database data.')
  }
  const models = new Map<number, string | null>()
  for (const row of value.models) {
    if (
      !Array.isArray(row) ||
      row.length !== 2 ||
      !isNonNegativeInt(row[0]) ||
      !(row[1] === null || typeof row[1] === 'string')
    ) {
      throw new Error('Invalid Rust Antigravity model entry.')
    }
    models.set(row[0], row[1])
  }
  return {
    candidates: value.candidates.map(parseCandidate),
    models
  }
}

export function parseAntigravityExternalResponse(raw: string): AntigravityExternalRustResult {
  const parsed: unknown = JSON.parse(raw)
  if (
    !isRecord(parsed) ||
    parsed.kind !== 'external' ||
    parsed.encoding !== 'compact-v1' ||
    !Array.isArray(parsed.readResults) ||
    !Array.isArray(parsed.files)
  ) {
    throw new Error('Invalid Rust Antigravity external response.')
  }
  const readResults: AntigravityExternalReadOutcome[] = parsed.readResults.map((entry) => {
    if (!isRecord(entry) || !isNonNegativeInt(entry.index) || typeof entry.ok !== 'boolean') {
      throw new Error('Invalid Rust Antigravity read outcome.')
    }
    return {
      index: entry.index,
      ok: entry.ok,
      ...('data' in entry ? { data: parseDatabaseData(entry.data) } : {})
    }
  })
  const files: AntigravityUsageFile[] = parsed.files.map((file) => {
    if (
      !isRecord(file) ||
      typeof file.root !== 'string' ||
      typeof file.path !== 'string' ||
      !Array.isArray(file.records)
    ) {
      throw new Error('Invalid Rust Antigravity usage file.')
    }
    return {
      root: file.root,
      path: file.path,
      records: file.records.map(parseRecord)
    }
  })
  return { readResults, files }
}

function parseJournalEvent(value: unknown): UsageLogEntry {
  const nullableInt = (v: unknown): v is number | null => v === null || isNonNegativeInt(v)
  if (
    !isRecord(value) ||
    typeof value.id !== 'string' ||
    value.provider !== 'antigravity' ||
    typeof value.sessionId !== 'string' ||
    typeof value.timestamp !== 'string' ||
    !(value.model === null || typeof value.model === 'string') ||
    !nullableInt(value.inputTokens) ||
    !nullableInt(value.outputTokens) ||
    !nullableInt(value.cachedInputTokens) ||
    !nullableInt(value.cacheWriteTokens) ||
    !nullableInt(value.totalTokens) ||
    !(value.costUsd === null || isFiniteNumber(value.costUsd))
  ) {
    throw new Error('Invalid Rust Antigravity journal usage event.')
  }
  return {
    id: value.id,
    provider: 'antigravity',
    sessionId: value.sessionId,
    timestamp: value.timestamp,
    model: value.model,
    inputTokens: value.inputTokens,
    outputTokens: value.outputTokens,
    cachedInputTokens: value.cachedInputTokens,
    cacheWriteTokens: value.cacheWriteTokens,
    totalTokens: value.totalTokens,
    costUsd: value.costUsd
  }
}

export function parseAntigravityJournalResponse(raw: string): AntigravityJournalRustResult {
  const parsed: unknown = JSON.parse(raw)
  if (
    !isRecord(parsed) ||
    parsed.kind !== 'journal' ||
    !Array.isArray(parsed.sessionOrder) ||
    !parsed.sessionOrder.every((id): id is string => typeof id === 'string') ||
    !Array.isArray(parsed.updatedSessions) ||
    !Array.isArray(parsed.reusedSessionIds) ||
    !parsed.reusedSessionIds.every((id): id is string => typeof id === 'string')
  ) {
    throw new Error('Invalid Rust Antigravity journal response.')
  }
  const updatedSessions: AntigravityJournalRustSession[] = parsed.updatedSessions.map((session) => {
    if (
      !isRecord(session) ||
      typeof session.sessionId !== 'string' ||
      typeof session.stamp !== 'string' ||
      !Array.isArray(session.events)
    ) {
      throw new Error('Invalid Rust Antigravity journal session.')
    }
    return {
      sessionId: session.sessionId,
      stamp: session.stamp,
      events: session.events.map(parseJournalEvent)
    }
  })
  return {
    sessionOrder: parsed.sessionOrder,
    updatedSessions,
    reusedSessionIds: parsed.reusedSessionIds
  }
}
