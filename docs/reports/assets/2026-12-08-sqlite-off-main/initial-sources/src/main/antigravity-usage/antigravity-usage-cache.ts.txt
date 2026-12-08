// Ported from pingdotgg/t3code@734ca3feeb356a3525439d52c8890bd5cee7f3b7
// apps/server/src/provider/Drivers/antigravityUsageReader.ts (MIT, Copyright 2026 T3 Tools Inc.).
// See resources/licenses/t3-code/LICENSE and docs/source-provenance.md.

import type { AntigravityUsageRecord, UsageCandidate } from './antigravity-model-ids'

export type AntigravityDatabaseData = {
  readonly candidates: UsageCandidate[]
  readonly models: Map<number, string | null>
} | null

export type CachedDatabase = {
  readonly fingerprint: string
  readonly data: AntigravityDatabaseData
}

export type AntigravityUsageFile = {
  readonly root: string
  readonly path: string
  readonly records: readonly AntigravityUsageRecord[]
}

export type AntigravityResolvedSnapshot = {
  readonly rootsKey: string
  readonly signature: string
  readonly files: readonly AntigravityUsageFile[]
  readonly errors: readonly string[]
  readonly existingDirs: ReadonlySet<string>
}

export type AntigravityUsageCache = {
  readonly databases: Map<string, CachedDatabase>
  resolved: AntigravityResolvedSnapshot | undefined
  lastScannedAtMs: number
  dirty: boolean
}

export const makeAntigravityUsageCache = (): AntigravityUsageCache => ({
  databases: new Map(),
  resolved: undefined,
  lastScannedAtMs: 0,
  dirty: false
})

export const ANTIGRAVITY_CACHE_FILE_NAME = 'usage-antigravity-cache-v1.json'
const ANTIGRAVITY_CACHE_VERSION = 1 as const

type SerializedCandidate = readonly [
  timestampMs: number,
  modelIndex: number,
  sessionIndex: number,
  uncachedInputTokens: number,
  cachedInputTokens: number,
  cacheCreationTokens: number,
  outputTokens: number,
  reasoningTokens: number,
  dedupeKey: string | null,
  modelId: number,
  modelQuality: number,
  timestampQuality: number,
  keys: readonly string[]
]

type SerializedDatabaseEntry = {
  readonly f: string
  readonly n?: true
  readonly m?: readonly (readonly [number, number | null])[]
  readonly c?: readonly SerializedCandidate[]
}

export function encodeAntigravityUsageCache(cache: AntigravityUsageCache): string {
  const strings: string[] = []
  const indexes = new Map<string, number>()
  const intern = (value: string): number => {
    let index = indexes.get(value)
    if (index === undefined) {
      index = strings.length
      strings.push(value)
      indexes.set(value, index)
    }
    return index
  }
  const databases: Record<string, SerializedDatabaseEntry> = {}
  for (const [canonical, entry] of cache.databases) {
    if (entry.data === null) {
      databases[canonical] = { f: entry.fingerprint, n: true }
      continue
    }
    const models: (readonly [number, number | null])[] = []
    for (const [id, model] of entry.data.models) {
      models.push([id, model === null ? null : intern(model)])
    }
    databases[canonical] = {
      f: entry.fingerprint,
      m: models,
      c: entry.data.candidates.map((candidate) => [
        candidate.record.timestampMs,
        intern(candidate.record.model),
        intern(candidate.record.sessionId),
        candidate.record.totals.uncachedInputTokens,
        candidate.record.totals.cachedInputTokens,
        candidate.record.totals.cacheCreationTokens,
        candidate.record.totals.outputTokens,
        candidate.record.totals.reasoningTokens,
        candidate.record.dedupeKey,
        candidate.modelId,
        candidate.modelQuality,
        candidate.timestampQuality,
        candidate.keys
      ])
    }
  }
  return JSON.stringify({ version: ANTIGRAVITY_CACHE_VERSION, strings, databases })
}

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value)

const isNonNegativeInt = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0

export function decodeAntigravityUsageCache(document: unknown): Map<string, CachedDatabase> {
  const databases = new Map<string, CachedDatabase>()
  if (typeof document !== 'object' || document === null) {
    return databases
  }
  const root = document as {
    readonly version?: unknown
    readonly strings?: unknown
    readonly databases?: unknown
  }
  const strings = root.strings
  if (
    root.version !== ANTIGRAVITY_CACHE_VERSION ||
    !Array.isArray(strings) ||
    !strings.every((value): value is string => typeof value === 'string') ||
    typeof root.databases !== 'object' ||
    root.databases === null
  ) {
    return databases
  }
  const stringAt = (index: unknown): string | undefined =>
    typeof index === 'number' ? strings[index] : undefined

  for (const [canonical, raw] of Object.entries(root.databases as Record<string, unknown>)) {
    if (typeof raw !== 'object' || raw === null) {
      continue
    }
    const entry = raw as Partial<SerializedDatabaseEntry>
    if (typeof entry.f !== 'string') {
      continue
    }
    if (entry.n === true) {
      databases.set(canonical, { fingerprint: entry.f, data: null })
      continue
    }
    if (!Array.isArray(entry.m) || !Array.isArray(entry.c)) {
      continue
    }
    const models = new Map<number, string | null>()
    let valid = true
    for (const row of entry.m) {
      if (!Array.isArray(row) || row.length !== 2 || !isFiniteNumber(row[0])) {
        valid = false
        break
      }
      const value = row[1] === null ? null : stringAt(row[1])
      if (row[1] !== null && value === undefined) {
        valid = false
        break
      }
      models.set(row[0], value ?? null)
    }
    if (!valid) {
      continue
    }
    const candidates: UsageCandidate[] = []
    for (const row of entry.c) {
      if (!Array.isArray(row) || row.length !== 13) {
        valid = false
        break
      }
      const [
        timestampMs,
        modelIndex,
        sessionIndex,
        uncachedInputTokens,
        cachedInputTokens,
        cacheCreationTokens,
        outputTokens,
        reasoningTokens,
        dedupeKey,
        modelId,
        modelQuality,
        timestampQuality,
        keys
      ] = row as readonly unknown[]
      const model = stringAt(modelIndex)
      const sessionId = stringAt(sessionIndex)
      if (
        !isFiniteNumber(timestampMs) ||
        model === undefined ||
        sessionId === undefined ||
        !isNonNegativeInt(uncachedInputTokens) ||
        !isNonNegativeInt(cachedInputTokens) ||
        !isNonNegativeInt(cacheCreationTokens) ||
        !isNonNegativeInt(outputTokens) ||
        !isNonNegativeInt(reasoningTokens) ||
        (dedupeKey !== null && typeof dedupeKey !== 'string') ||
        !isNonNegativeInt(modelId) ||
        !isNonNegativeInt(modelQuality) ||
        !isNonNegativeInt(timestampQuality) ||
        !Array.isArray(keys) ||
        !keys.every((key): key is string => typeof key === 'string')
      ) {
        valid = false
        break
      }
      candidates.push({
        record: {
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
          reportedCostUsd: null,
          speed: 'standard',
          dedupeKey
        },
        modelId,
        modelQuality,
        keys,
        timestampQuality
      })
    }
    if (!valid) {
      continue
    }
    databases.set(canonical, { fingerprint: entry.f, data: { candidates, models } })
  }
  return databases
}
