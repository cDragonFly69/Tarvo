import { readFile, stat } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { UsageCacheSnapshotWriter } from '../usage/cache/usage-cache-snapshot-writer'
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
import type { EnrichedAntigravityEvent } from './antigravity-usage-snapshot'

export type AntigravityScanResult = {
  journalEntries: EnrichedAntigravityEvent[]
  externalEntries: EnrichedAntigravityEvent[]
}

export class AntigravityUsageScanner {
  private journalEntries: EnrichedAntigravityEvent[] = []
  private externalEntries: EnrichedAntigravityEvent[] = []
  private journalScan = new AntigravityJournalUsageScan()
  private journalFileIdentity: string | null = null
  private readonly usageCache = makeAntigravityUsageCache()
  private readonly cacheWriter: UsageCacheSnapshotWriter
  private readonly loaded: Promise<void>

  constructor(
    private readonly userDataPath: string,
    private readonly directories?: readonly string[]
  ) {
    const file = join(userDataPath, ANTIGRAVITY_CACHE_FILE_NAME)
    this.cacheWriter = new UsageCacheSnapshotWriter('[antigravity-usage-cache]', () => file)
    this.loaded = readFile(file, 'utf8')
      .then((text) => {
        for (const [canonical, entry] of decodeAntigravityUsageCache(JSON.parse(text))) {
          this.usageCache.databases.set(canonical, entry)
        }
      })
      .catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') {
          console.warn('[antigravity-usage] Rebuilding unreadable scan cache:', error.message)
        }
      })
  }

  async scan(): Promise<AntigravityScanResult> {
    await this.loaded
    await this.scanJournal()
    await this.scanAntigravityDatabases()
    return { journalEntries: this.journalEntries, externalEntries: this.externalEntries }
  }

  private async scanJournal(): Promise<void> {
    const file = join(this.userDataPath, 'agent-session-domain.db')
    const entries = new Map<string, EnrichedAntigravityEvent>()
    const fileStat = await stat(file, { bigint: true }).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') {
        return null
      }
      throw error
    })
    if (fileStat) {
      const identity = `${fileStat.dev}:${fileStat.ino}`
      if (identity !== this.journalFileIdentity) {
        this.journalScan = new AntigravityJournalUsageScan()
        this.journalFileIdentity = identity
      }
      const scanned = await this.journalScan.scan(file)
      for (const event of scanned.events) {
        entries.set(event.id, { ...event, source: 'Tavro', reasoningTokens: 0 })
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
    const dirs = this.directories ?? (await resolveAntigravityConversationDirs())
    const result = await readAntigravityUsage(dirs, 0, this.usageCache)
    // A partial read must not replace the last verified report or its persisted source cache.
    if (result.errors.length > 0) {
      throw new Error('Antigravity usage scan incomplete: unable to read all sources')
    }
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
      await this.cacheWriter
        .write(() => encodeAntigravityUsageCache(this.usageCache))
        .catch((error: unknown) => {
          this.usageCache.dirty = true
          console.warn('[antigravity-usage] Could not persist scan cache:', error)
        })
    }
  }
}
