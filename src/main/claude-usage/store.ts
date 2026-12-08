import { claudeTokenDays } from '../usage/reporting/token-usage/agent-token-usage'
import { join } from 'node:path'
import type {
  ClaudeUsageBreakdownKind,
  ClaudeUsageBreakdownRow,
  ClaudeUsageDailyPoint,
  ClaudeUsageRange,
  ClaudeUsageScope,
  ClaudeUsageSessionRow,
  ClaudeUsageSnapshot,
  ClaudeUsageSummary
} from '../../shared/agent-usage/analytics/claude-usage-types'
import type { AutomationRunUsage } from '../../shared/automations/history/automation-run'
import type { UsageStoreHost } from '../usage/usage-store-host'
import {
  createUsageTimeWindow,
  usageEventsInWindow,
  usageHourBucket,
  usageHourlyPoints
} from '../usage/reporting/range-query/usage-event-window'
import { withUsageModelSeries } from '../usage/reporting/range-query/usage-model-series'
import {
  UsageSnapshotCache,
  usageSnapshotKey
} from '../usage/reporting/range-query/usage-snapshot-cache'
import type { UsageTimeWindow } from '../../shared/agent-usage/analytics/usage-hourly-types'
import { getFilteredDaily } from './claude-usage-scope-filters'
import { aggregateClaudeUsage } from './usage-aggregation'
import type {
  ClaudeUsageAttributedTurn,
  ClaudeUsageDailyAggregate,
  ClaudeUsagePersistedState
} from './types'
import {
  scanClaudeUsageFilesViaWorker,
  splitUsageCacheFileViaWorker
} from '../usage/scan-worker/usage-scan-worker-spawn'
import { UsageProviderStoreLifecycle } from '../usage/provider-lifecycle/usage-provider-store-lifecycle'
import { buildBreakdown, buildDaily, buildSummary } from './claude-usage-report-aggregation'
import { buildRecentSessions } from './claude-usage-session-rows'
import type { AutomationUsageLookupInput } from './claude-usage-automation-attribution'
import { resolveAutomationRunUsage } from './claude-usage-automation-attribution'
import {
  parseClaudeUsageReport,
  readClaudeUsageReportFile,
  serializeClaudeUsageReport
} from './persisted-usage-report'

// Pre-v6 totals lack stable fork ownership or the 1-hour cache-write split and must be rescanned.
// v7 stores protected column checkpoints on the worker and a separately protected report.
const SCHEMA_VERSION = 8
const EMPTY_HOUR: Omit<ClaudeUsageDailyPoint, 'day'> = {
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  estimatedCostUsd: 0,
  hasUnpricedUsage: false
}

function getDefaultState(): ClaudeUsagePersistedState {
  return {
    schemaVersion: SCHEMA_VERSION,
    worktreeFingerprint: null,
    processedFiles: [],
    sessions: [],
    dailyAggregates: [],
    scanState: {
      enabled: false,
      lastScanStartedAt: null,
      lastScanCompletedAt: null,
      lastScanError: null
    }
  }
}

function normalizePersistedState(state: ClaudeUsagePersistedState): ClaudeUsagePersistedState {
  if (state.schemaVersion === SCHEMA_VERSION) {
    return state
  }
  // Scanner changes invalidate totals, but preserving enabled keeps existing tracking on.
  const defaults = getDefaultState()
  return {
    ...defaults,
    scanState: {
      ...defaults.scanState,
      enabled: state.scanState.enabled ?? defaults.scanState.enabled
    }
  }
}

export class ClaudeUsageStore extends UsageProviderStoreLifecycle<
  'processedFiles',
  ClaudeUsagePersistedState,
  'hasAnyClaudeData'
> {
  private readonly snapshots = new UsageSnapshotCache<ClaudeUsageSnapshot>()

  constructor(host: UsageStoreHost) {
    super(host, {
      tokenUsage: {
        provider: 'claude',
        selectDays: (state) => claudeTokenDays(state.dailyAggregates)
      },
      logTag: '[claude-usage]',
      usageLogProvider: 'claude',
      resolveCacheFile: () => join(host.userDataPath, 'tavro-claude-usage.json'),
      createDefaultState: getDefaultState,
      normalizeState: normalizePersistedState,
      parseReport: parseClaudeUsageReport,
      readFallbackCache: readClaudeUsageReportFile,
      serializeReport: serializeClaudeUsageReport,
      providerId: 'claude',
      sourceKey: 'processedFiles',
      dataPresenceKey: 'hasAnyClaudeData',
      scan: async (worktrees, sourceCache, previous) => {
        const profileDirs = await host.claudeProfileDirs()
        host.signal.throwIfAborted()
        return scanClaudeUsageFilesViaWorker(worktrees, sourceCache, profileDirs, previous)
      },
      splitCacheFile: splitUsageCacheFileViaWorker
    })
  }

  async getSnapshot(
    scope: ClaudeUsageScope,
    range: ClaudeUsageRange,
    recentSessionLimit = 10,
    untilTime?: string
  ): Promise<ClaudeUsageSnapshot> {
    const window = range === '24h' ? createUsageTimeWindow(untilTime) : undefined
    const state = { ...this.state }
    const snapshot = await this.snapshots.readAsync(
      state,
      usageSnapshotKey(scope, range, recentSessionLimit, window),
      () => this.buildSnapshot(state, scope, range, recentSessionLimit, window)
    )
    return { ...snapshot, scanState: this.getScanState() }
  }

  private async buildSnapshot(
    source: ClaudeUsagePersistedState,
    scope: ClaudeUsageScope,
    range: ClaudeUsageRange,
    recentSessionLimit: number,
    window: UsageTimeWindow | undefined
  ): Promise<ClaudeUsageSnapshot> {
    const events = window ? usageEventsInWindow(source.sessions, scope, window) : []
    const start = window ? Date.parse(window.sinceTime) : 0
    const projected = window
      ? await aggregateClaudeUsage(events, 'sessions', undefined, (event) =>
          usageHourBucket(event.timestamp, start)
        )
      : undefined
    const state = projected
      ? { ...source, sessions: projected.sessions, dailyAggregates: projected.dailyAggregates }
      : source
    const queryRange = range === '24h' ? 'all' : range
    const buildHourly = window
      ? (selected: ClaudeUsageDailyAggregate[]) =>
          usageHourlyPoints<ClaudeUsageAttributedTurn, ClaudeUsageDailyPoint>(
            [],
            window,
            () => buildDaily({ ...state, dailyAggregates: selected }, 'all', 'all'),
            EMPTY_HOUR
          )
      : undefined
    return {
      window,
      hourly: buildHourly?.(projected?.hourlyAggregates ?? []),
      scanState: this.getScanState(),
      summary: { ...buildSummary(state, scope, queryRange), range },
      daily: buildDaily(state, scope, queryRange),
      modelBreakdown: withUsageModelSeries(
        buildBreakdown(state, scope, queryRange, 'model'),
        getFilteredDaily(state, scope, queryRange),
        projected?.hourlyAggregates ?? [],
        (dailyAggregates) => buildDaily({ ...state, dailyAggregates }, 'all', 'all'),
        buildHourly
      ),
      projectBreakdown: buildBreakdown(state, scope, queryRange, 'project'),
      recentSessions: buildRecentSessions(state, scope, queryRange, recentSessionLimit)
    }
  }

  async getSummary(scope: ClaudeUsageScope, range: ClaudeUsageRange): Promise<ClaudeUsageSummary> {
    await this.refresh(false)
    return (await this.getSnapshot(scope, range)).summary
  }

  async getDaily(
    scope: ClaudeUsageScope,
    range: ClaudeUsageRange
  ): Promise<ClaudeUsageDailyPoint[]> {
    await this.refresh(false)
    return (await this.getSnapshot(scope, range)).daily
  }

  async getBreakdown(
    scope: ClaudeUsageScope,
    range: ClaudeUsageRange,
    kind: ClaudeUsageBreakdownKind
  ): Promise<ClaudeUsageBreakdownRow[]> {
    await this.refresh(false)
    const snapshot = await this.getSnapshot(scope, range)
    return kind === 'model'
      ? snapshot.modelBreakdown.map(({ daily: _daily, hourly: _hourly, ...row }) => row)
      : snapshot.projectBreakdown
  }

  async getRecentSessions(
    scope: ClaudeUsageScope,
    range: ClaudeUsageRange,
    limit = 12
  ): Promise<ClaudeUsageSessionRow[]> {
    await this.refresh(false)
    return (await this.getSnapshot(scope, range, limit)).recentSessions
  }

  async getAutomationRunUsage(input: AutomationUsageLookupInput): Promise<AutomationRunUsage> {
    await this.whenLoaded()
    return resolveAutomationRunUsage(input, {
      getState: () => this.state,
      refresh: (force) => this.refresh(force),
      isScanning: () => this.getScanState().isScanning
    })
  }
}
