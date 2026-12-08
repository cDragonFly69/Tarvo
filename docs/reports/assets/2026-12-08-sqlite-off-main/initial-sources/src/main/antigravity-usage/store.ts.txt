import { existsSync, statSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import Database from '../sqlite/sync-database'
import type { UsageStoreHost } from '../usage/usage-store-host'
import { UsageCacheSnapshotWriter } from '../usage/cache/usage-cache-snapshot-writer'
import type {
  CodexUsageRange,
  CodexUsageScope
} from '../../shared/agent-usage/analytics/codex-usage-types'
import type { AntigravityUsageSnapshot } from '../../shared/agent-usage/analytics/antigravity-usage-types'
import type { UsageLogEntry } from '../../shared/agent-usage/analytics/usage-log-types'
import { AntigravityJournalUsageScan } from './journal-usage-scan'
import { estimateAntigravityUsageCost } from './antigravity-model-pricing'
import {
  ANTIGRAVITY_CACHE_FILE_NAME,
  decodeAntigravityUsageCache,
  encodeAntigravityUsageCache,
  makeAntigravityUsageCache
} from './antigravity-usage-cache'
import {
  readAntigravityUsage,
  resolveAntigravityConversationDirs
} from './antigravity-usage-reader'
import {
  buildAntigravityUsageSnapshot,
  type EnrichedAntigravityEvent
} from './antigravity-usage-snapshot'

const RESCAN_MS = 15_000

export class AntigravityUsageStore {
  private enabled = false
  private loaded: Promise<void>
  private journalEntries: EnrichedAntigravityEvent[] = []
  private externalEntries: EnrichedAntigravityEvent[] = []
  private lastStarted: number | null = null
  private lastCompleted: number | null = null
  private lastError: string | null = null
  private stopping = false
  private scanPromise: Promise<void> | null = null
  private journalScan = new AntigravityJournalUsageScan()
  private journalFileIdentity: string | null = null
  private readonly usageCache = makeAntigravityUsageCache()
  private readonly writer: UsageCacheSnapshotWriter
  private readonly cacheWriter: UsageCacheSnapshotWriter

  constructor(private readonly host: UsageStoreHost) {
    const file = join(host.userDataPath, 'tavro-antigravity-usage.json')
    const cacheFile = join(host.userDataPath, ANTIGRAVITY_CACHE_FILE_NAME)
    this.writer = new UsageCacheSnapshotWriter('[antigravity-usage]', () => file)
    this.cacheWriter = new UsageCacheSnapshotWriter('[antigravity-usage-cache]', () => cacheFile)
    this.loaded = Promise.all([
      readFile(file, 'utf8')
        .then((text) => {
          const state: unknown = JSON.parse(text)
          this.enabled =
            typeof state === 'object' &&
            state !== null &&
            'enabled' in state &&
            state.enabled === true
        })
        .catch((error: NodeJS.ErrnoException) => {
          if (error.code !== 'ENOENT') {
            this.lastError = error.message
          }
        }),
      readFile(cacheFile, 'utf8')
        .then((text) => {
          const parsed: unknown = JSON.parse(text)
          for (const [canonical, entry] of decodeAntigravityUsageCache(parsed)) {
            this.usageCache.databases.set(canonical, entry)
          }
        })
        .catch(() => {
          // Missing or corrupt cache rebuilds cleanly on next scan.
        })
    ]).then(() => undefined)
  }

  whenLoaded(): Promise<void> {
    return this.loaded
  }
  stopScanAdmission(): void {
    this.stopping = true
  }
  async settleScansForShutdown(): Promise<void> {
    await this.scanPromise
  }
  async flush(): Promise<void> {
    await Promise.all([this.writer.flush(), this.cacheWriter.flush()])
  }
  getScanState(): AntigravityUsageSnapshot['scanState'] {
    return {
      enabled: this.enabled,
      isScanning: this.scanPromise !== null,
      lastScanStartedAt: this.lastStarted,
      lastScanCompletedAt: this.lastCompleted,
      lastScanError: this.lastError,
      hasAnyAntigravityData: this.externalEntries.length > 0 || this.journalEntries.length > 0
    }
  }
  async setEnabled(enabled: boolean): Promise<AntigravityUsageSnapshot['scanState']> {
    await this.loaded
    this.enabled = enabled
    await this.writer.write(() => JSON.stringify({ enabled }))
    return this.getScanState()
  }
  async refresh(force = false): Promise<AntigravityUsageSnapshot['scanState']> {
    await this.loaded
    if (this.scanPromise) {
      await this.scanPromise
      return this.getScanState()
    }
    if (
      this.stopping ||
      !this.enabled ||
      (!force && this.lastCompleted !== null && Date.now() - this.lastCompleted < RESCAN_MS)
    ) {
      return this.getScanState()
    }
    const scan = this.scanAll()
    this.scanPromise = scan
    try {
      await scan
    } finally {
      this.scanPromise = null
    }
    return this.getScanState()
  }

  private async scanAll(): Promise<void> {
    this.host.signal.throwIfAborted()
    this.lastStarted = Date.now()
    try {
      this.scanJournal()
      await this.scanAntigravityDatabases()
      this.lastCompleted = Date.now()
      this.lastError = null
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : String(error)
      throw error
    }
  }

  private scanJournal(): void {
    const file = join(this.host.userDataPath, 'agent-session-domain.db')
    const entries = new Map<string, EnrichedAntigravityEvent>()
    if (existsSync(file)) {
      const fileStat = statSync(file, { bigint: true })
      const identity = `${fileStat.dev}:${fileStat.ino}`
      if (identity !== this.journalFileIdentity) {
        this.journalScan = new AntigravityJournalUsageScan()
        this.journalFileIdentity = identity
      }
      const db = new Database(file, { readonly: true, fileMustExist: true })
      try {
        for (const event of this.journalScan.scan(db).events) {
          entries.set(event.id, { ...event, source: 'Tavro', reasoningTokens: 0 })
        }
      } finally {
        db.close()
      }
    } else {
      this.journalScan = new AntigravityJournalUsageScan()
      this.journalFileIdentity = null
    }
    this.journalEntries = [...entries.values()].sort((a, b) =>
      b.timestamp.localeCompare(a.timestamp)
    )
  }

  private async scanAntigravityDatabases(): Promise<void> {
    const dirs = await resolveAntigravityConversationDirs()
    const result = await readAntigravityUsage(dirs, 0, this.usageCache)
    this.host.signal.throwIfAborted()
    const entries: EnrichedAntigravityEvent[] = []
    for (const file of result.files) {
      const rootSource = basename(dirname(file.root)) || 'antigravity'
      for (const [index, record] of file.records.entries()) {
        const { uncachedInputTokens, cachedInputTokens, cacheCreationTokens, outputTokens } =
          record.totals
        const totalTokens =
          uncachedInputTokens + cachedInputTokens + cacheCreationTokens + outputTokens
        const priced = estimateAntigravityUsageCost(record.rateModel ?? record.model, record.totals)
        entries.push({
          id: record.dedupeKey ?? `antigravity:${record.sessionId}:${index}`,
          provider: 'antigravity',
          sessionId: record.sessionId,
          timestamp: new Date(record.timestampMs).toISOString(),
          model: record.model || null,
          source: rootSource,
          inputTokens: uncachedInputTokens,
          outputTokens,
          cachedInputTokens,
          cacheWriteTokens: cacheCreationTokens,
          totalTokens,
          costUsd: priced.costUsd,
          reasoningTokens: record.totals.reasoningTokens,
          ...(priced.costDetails ? { costDetails: priced.costDetails } : {})
        })
      }
    }
    this.externalEntries = entries.sort((a, b) => b.timestamp.localeCompare(a.timestamp))
    if (this.usageCache.dirty) {
      this.usageCache.dirty = false
      void this.cacheWriter
        .write(() => encodeAntigravityUsageCache(this.usageCache))
        .catch(() => {
          this.usageCache.dirty = true
        })
    }
  }

  private entriesForScope(scope: CodexUsageScope): readonly EnrichedAntigravityEvent[] {
    if (scope === 'tavro') {
      return this.journalEntries
    }
    return this.externalEntries.length > 0 ? this.externalEntries : this.journalEntries
  }

  async getUsageLog(scope: CodexUsageScope, limit = 200): Promise<UsageLogEntry[]> {
    if (
      !['tavro', 'all'].includes(scope) ||
      !Number.isSafeInteger(limit) ||
      limit < 0 ||
      limit > 1000
    ) {
      throw new Error('Invalid Antigravity usage log query')
    }
    await this.refresh()
    const now = Date.now()
    return this.enabled
      ? this.entriesForScope(scope)
          .filter(
            (event) =>
              Date.parse(event.timestamp) >= now - 48 * 3_600_000 &&
              Date.parse(event.timestamp) <= now
          )
          .slice(0, limit)
      : []
  }

  async getSnapshot(
    scope: CodexUsageScope,
    range: CodexUsageRange,
    _limit = 10,
    untilTime?: string
  ): Promise<AntigravityUsageSnapshot> {
    if (!['tavro', 'all'].includes(scope) || !['24h', '7d', '30d', '90d', 'all'].includes(range)) {
      throw new Error('Invalid Antigravity usage scope or range')
    }
    await this.refresh()
    return buildAntigravityUsageSnapshot({
      enabled: this.enabled,
      entries: this.entriesForScope(scope),
      scanState: this.getScanState(),
      scope,
      range,
      untilTime
    })
  }
  async getSummary(scope: CodexUsageScope, range: CodexUsageRange) {
    return (await this.getSnapshot(scope, range)).summary
  }
  async getDaily(scope: CodexUsageScope, range: CodexUsageRange) {
    return (await this.getSnapshot(scope, range)).daily
  }
  async getBreakdown(scope: CodexUsageScope, range: CodexUsageRange, kind: string) {
    const result = await this.getSnapshot(scope, range)
    return kind === 'model' ? result.modelBreakdown : result.projectBreakdown
  }
  async getRecentSessions(scope: CodexUsageScope, range: CodexUsageRange) {
    return (await this.getSnapshot(scope, range)).recentSessions
  }
}
