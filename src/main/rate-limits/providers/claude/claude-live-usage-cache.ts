import { mkdir, readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type {
  ProviderRateLimits,
  RateLimitWindow
} from '../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { CoalescingFileWriter } from '../../../filesystem/coalescing-file-writer'
import { durableWriteTempPath, writeFileDurable } from '../../../filesystem/durable-file-write'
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

async function readStore(path: string): Promise<CacheStore> {
  try {
    const parsed: Partial<CacheStore> | null = JSON.parse(await readFile(path, 'utf8'))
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

/** Reads the file once; later reads and writes use memory, and saves land behind the caller. */
export class ClaudeLiveUsageCache {
  private readonly writer: CoalescingFileWriter<string>

  private constructor(
    path: string,
    private readonly store: CacheStore
  ) {
    this.writer = new CoalescingFileWriter(async (text) => {
      try {
        await mkdir(dirname(path), { recursive: true })
        await writeFileDurable(durableWriteTempPath(path), path, text, 0o600)
      } catch {
        // Non-fatal, and the next reading saves again.
      }
      return true
    })
  }

  static async load(path: string): Promise<ClaudeLiveUsageCache> {
    return new ClaudeLiveUsageCache(path, await readStore(path))
  }

  read(configDir: string | null | undefined, now: number = Date.now()): ProviderRateLimits | null {
    const key = configDir?.trim()
    if (!key) {
      return null
    }
    const entry = this.store.entries[key]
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

  write(configDir: string | null | undefined, limits: ProviderRateLimits): void {
    const key = configDir?.trim()
    if (!key || (!limits.session && !limits.weekly)) {
      return
    }
    this.store.entries[key] = {
      session: limits.session,
      weekly: limits.weekly,
      updatedAt: limits.updatedAt,
      ...(limits.usageMetadata?.authProvenance
        ? { authProvenance: limits.usageMetadata.authProvenance }
        : {}),
      ...(limits.planType ? { planType: limits.planType } : {})
    }
    this.writer.save(JSON.stringify(this.store))
  }

  async saved(): Promise<void> {
    await this.writer.landed()
  }
}

const opened = new Map<string, Promise<ClaudeLiveUsageCache>>()

/** One shared cache per file, so every reader sees a write before it reaches disk. */
export async function openClaudeLiveUsageCache(): Promise<ClaudeLiveUsageCache | null> {
  const path = defaultCachePath()
  if (!path) {
    return null
  }
  let cache = opened.get(path)
  if (!cache) {
    cache = ClaudeLiveUsageCache.load(path)
    opened.set(path, cache)
  }
  return cache
}
