import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type {
  ProviderRateLimits,
  RateLimitWindow
} from '../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { getCanonicalUserDataPath } from '../../../persistence/loading-store/user-data-path'

const CACHE_FILE_NAME = 'claude-live-usage-cache.json'
// Retain passive live readings up to 7d (bounded by each window's resetsAt).
const MAX_CACHE_AGE_MS = 7 * 24 * 60 * 60 * 1000

type CachedClaudeEntry = {
  session: RateLimitWindow | null
  weekly: RateLimitWindow | null
  updatedAt: number
  authProvenance?: string
  planType?: string | null
}

type CacheStore = {
  version: 1
  entries: Record<string, CachedClaudeEntry>
}

function defaultCachePath(): string | null {
  try {
    return join(getCanonicalUserDataPath(), CACHE_FILE_NAME)
  } catch {
    return null
  }
}

function isValidWindow(value: unknown, now: number): value is RateLimitWindow {
  if (typeof value !== 'object' || value === null) {
    return false
  }
  const candidate = value as Partial<RateLimitWindow>
  if (
    typeof candidate.usedPercent !== 'number' ||
    !Number.isFinite(candidate.usedPercent) ||
    typeof candidate.windowMinutes !== 'number' ||
    !Number.isFinite(candidate.windowMinutes)
  ) {
    return false
  }
  if (candidate.resetsAt !== null && candidate.resetsAt !== undefined) {
    if (typeof candidate.resetsAt !== 'number' || !Number.isFinite(candidate.resetsAt)) {
      return false
    }
    if (candidate.resetsAt <= now) {
      return false
    }
  }
  return true
}

function readStore(path: string): CacheStore {
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8')) as Partial<CacheStore>
    if (
      parsed?.version === 1 &&
      parsed.entries &&
      typeof parsed.entries === 'object' &&
      !Array.isArray(parsed.entries)
    ) {
      return { version: 1, entries: { ...parsed.entries } }
    }
  } catch {
    // Missing or corrupt cache starts empty.
  }
  return { version: 1, entries: {} }
}

function writeStore(path: string, store: CacheStore): void {
  try {
    mkdirSync(dirname(path), { recursive: true })
    const tmp = `${path}.${process.pid}.${Date.now()}.tmp`
    writeFileSync(tmp, JSON.stringify(store), { encoding: 'utf8', mode: 0o600 })
    renameSync(tmp, path)
  } catch {
    // Non-fatal: in-memory live usage remains active even if disk write fails.
  }
}

export function readCachedClaudeLiveUsage(
  configDir: string | null | undefined,
  now: number = Date.now(),
  cachePath?: string | null
): ProviderRateLimits | null {
  const key = configDir?.trim()
  const path = cachePath ?? defaultCachePath()
  if (!key || !path) {
    return null
  }
  const entry = readStore(path).entries[key]
  if (!entry || typeof entry.updatedAt !== 'number' || now - entry.updatedAt > MAX_CACHE_AGE_MS) {
    return null
  }
  const session = isValidWindow(entry.session, now) ? entry.session : null
  const weekly = isValidWindow(entry.weekly, now) ? entry.weekly : null
  if (!session && !weekly) {
    return null
  }
  return {
    provider: 'claude',
    session,
    weekly,
    ...(entry.planType ? { planType: entry.planType } : {}),
    updatedAt: entry.updatedAt,
    error: null,
    status: 'ok',
    usageMetadata: {
      source: 'live-session',
      lastSuccessfulSource: 'live-session',
      ...(entry.authProvenance ? { authProvenance: entry.authProvenance } : {})
    }
  }
}

export function writeCachedClaudeLiveUsage(
  configDir: string | null | undefined,
  limits: ProviderRateLimits,
  cachePath?: string | null
): void {
  const key = configDir?.trim()
  const path = cachePath ?? defaultCachePath()
  if (!key || !path || (!limits.session && !limits.weekly)) {
    return
  }
  const store = readStore(path)
  store.entries[key] = {
    session: limits.session,
    weekly: limits.weekly,
    updatedAt: limits.updatedAt,
    ...(limits.usageMetadata?.authProvenance
      ? { authProvenance: limits.usageMetadata.authProvenance }
      : {}),
    ...(limits.planType ? { planType: limits.planType } : {})
  }
  writeStore(path, store)
}
