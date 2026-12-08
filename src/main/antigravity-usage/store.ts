import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { UsageStoreHost } from '../usage/usage-store-host'
import { UsageCacheSnapshotWriter } from '../usage/cache/usage-cache-snapshot-writer'
import type {
  CodexUsageRange,
  CodexUsageScope
} from '../../shared/agent-usage/analytics/codex-usage-types'
import type { AntigravityUsageSnapshot } from '../../shared/agent-usage/analytics/antigravity-usage-types'
import type { UsageLogEntry } from '../../shared/agent-usage/analytics/usage-log-types'
import { scanAntigravityUsageViaWorker } from '../usage/scan-worker/usage-scan-worker-spawn'
import type { AntigravityScanResult } from './antigravity-usage-scanner'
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
  private readonly writer: UsageCacheSnapshotWriter

  constructor(
    private readonly host: UsageStoreHost,
    private readonly scan: (
      path: string
    ) => Promise<AntigravityScanResult> = scanAntigravityUsageViaWorker
  ) {
    const file = join(host.userDataPath, 'tavro-antigravity-usage.json')
    this.writer = new UsageCacheSnapshotWriter('[antigravity-usage]', () => file)
    this.loaded = readFile(file, 'utf8')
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
      })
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
    await this.writer.flush()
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
      const result = await this.scan(this.host.userDataPath)
      this.host.signal.throwIfAborted()
      this.journalEntries = result.journalEntries
      this.externalEntries = result.externalEntries
      this.lastCompleted = Date.now()
      this.lastError = null
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : String(error)
      throw error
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
