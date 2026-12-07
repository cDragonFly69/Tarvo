import { codexOpenCodeTokenDays } from '../usage/reporting/token-usage/agent-token-usage'
import { join } from 'node:path'
import type {
  CodexUsageBreakdownKind,
  CodexUsageBreakdownRow,
  CodexUsageDailyPoint,
  CodexUsageRange,
  CodexUsageScope,
  CodexUsageSessionRow,
  CodexUsageSnapshot,
  CodexUsageSummary
} from '../../shared/agent-usage/analytics/codex-usage-types'
import type { AutomationRunUsage } from '../../shared/automations/history/automation-run'
import type { UsageStoreHost } from '../usage/usage-store-host'
import {
  createUsageTimeWindow,
  usageEventsInWindow,
  usageHourlyPoints
} from '../usage/reporting/range-query/usage-event-window'
import { withUsageModelSeries } from '../usage/reporting/range-query/usage-model-series'
import {
  UsageSnapshotCache,
  usageSnapshotKey
} from '../usage/reporting/range-query/usage-snapshot-cache'
import type { UsageTimeWindow } from '../../shared/agent-usage/analytics/usage-hourly-types'
import { getFilteredDaily } from './codex-usage-scope-filters'
import { codexUsageAggregation } from './codex-usage-aggregation'
import type { CodexUsageAttributedEvent, CodexUsagePersistedState } from './types'
import type { AutomationUsageLookupInput } from './codex-automation-run-attribution'
import { CODEX_USAGE_SCHEMA_VERSION, codexUsageProvider } from './codex-usage-provider'
import { resolveCodexAutomationRunUsage } from './codex-automation-run-attribution'
import { buildRecentSessions } from './codex-usage-session-rows'
import { buildBreakdown, buildDaily, buildSummary } from './codex-usage-rollup-projections'
import { UsageProviderStoreLifecycle } from '../usage/provider-lifecycle/usage-provider-store-lifecycle'
import { splitUsageCacheFileViaWorker } from '../usage/scan-worker/usage-scan-worker-spawn'

const SCHEMA_VERSION = CODEX_USAGE_SCHEMA_VERSION
const EMPTY_HOUR: Omit<CodexUsageDailyPoint, 'day'> = {
  inputTokens: 0,
  cachedInputTokens: 0,
  outputTokens: 0,
  reasoningOutputTokens: 0,
  totalTokens: 0,
  estimatedCostUsd: 0,
  hasUnpricedUsage: false
}

function getDefaultState(): CodexUsagePersistedState {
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

export function normalizePersistedState(state: CodexUsagePersistedState): CodexUsagePersistedState {
  if (state.schemaVersion !== SCHEMA_VERSION) {
    // Rebuild incompatible projections while preserving the user's tracking preference.
    const defaults = getDefaultState()
    return {
      ...defaults,
      scanState: {
        ...defaults.scanState,
        enabled: state.scanState?.enabled ?? defaults.scanState.enabled
      }
    }
  }
  return {
    ...state,
    sessions: state.sessions.map((session) => ({
      ...session,
      locationModelBreakdown: session.locationModelBreakdown ?? []
    }))
  }
}

export class CodexUsageStore extends UsageProviderStoreLifecycle<
  'processedFiles',
  CodexUsagePersistedState,
  'hasAnyCodexData'
> {
  private readonly snapshots = new UsageSnapshotCache<CodexUsageSnapshot>()

  constructor(host: UsageStoreHost) {
    super(host, {
      tokenUsage: {
        provider: 'codex',
        selectDays: (state) => codexOpenCodeTokenDays(state.dailyAggregates)
      },
      logTag: '[codex-usage]',
      usageLogProvider: 'codex',
      resolveCacheFile: () => join(host.userDataPath, 'tavro-codex-usage.json'),
      createDefaultState: getDefaultState,
      normalizeState: normalizePersistedState,
      sourceKey: 'processedFiles',
      dataPresenceKey: 'hasAnyCodexData',
      scan: codexUsageProvider.scan,
      splitCacheFile: splitUsageCacheFileViaWorker
    })
  }

  getSnapshot(
    scope: CodexUsageScope,
    range: CodexUsageRange,
    recentSessionLimit = 10,
    untilTime?: string
  ): CodexUsageSnapshot {
    const window = range === '24h' ? createUsageTimeWindow(untilTime) : undefined
    const snapshot = this.snapshots.read(
      this.state,
      usageSnapshotKey(scope, range, recentSessionLimit, window),
      () => this.buildSnapshot(scope, range, recentSessionLimit, window)
    )
    return { ...snapshot, scanState: this.getScanState() }
  }

  private buildSnapshot(
    scope: CodexUsageScope,
    range: CodexUsageRange,
    recentSessionLimit: number,
    window: UsageTimeWindow | undefined
  ): CodexUsageSnapshot {
    const events = window ? usageEventsInWindow(this.state.sessions, scope, window) : []
    const state = window
      ? { ...this.state, ...codexUsageAggregation.aggregate(events, 'sessions') }
      : this.state
    const queryRange = window ? 'all' : range
    const buildHourly = window
      ? (selected: Omit<CodexUsageAttributedEvent, 'eventKey' | 'cwd'>[]) =>
          usageHourlyPoints(
            selected,
            window,
            (hourlyEvents, dayFor) =>
              buildDaily(
                { ...state, ...codexUsageAggregation.aggregate(hourlyEvents, 'daily', dayFor) },
                'all',
                'all'
              ),
            EMPTY_HOUR
          )
      : undefined
    return {
      window,
      hourly: buildHourly?.(events),
      scanState: this.getScanState(),
      summary: { ...buildSummary(state, scope, queryRange), range },
      daily: buildDaily(state, scope, queryRange),
      modelBreakdown: withUsageModelSeries(
        buildBreakdown(state, scope, queryRange, 'model'),
        getFilteredDaily(state, scope, queryRange),
        events,
        (dailyAggregates) => buildDaily({ ...state, dailyAggregates }, 'all', 'all'),
        buildHourly
      ),
      projectBreakdown: buildBreakdown(state, scope, queryRange, 'project'),
      recentSessions: buildRecentSessions(state, scope, queryRange, recentSessionLimit)
    }
  }

  async getSummary(scope: CodexUsageScope, range: CodexUsageRange): Promise<CodexUsageSummary> {
    await this.refresh(false)
    return buildSummary(this.state, scope, range)
  }

  async getDaily(scope: CodexUsageScope, range: CodexUsageRange): Promise<CodexUsageDailyPoint[]> {
    await this.refresh(false)
    return buildDaily(this.state, scope, range)
  }

  async getBreakdown(
    scope: CodexUsageScope,
    range: CodexUsageRange,
    kind: CodexUsageBreakdownKind
  ): Promise<CodexUsageBreakdownRow[]> {
    await this.refresh(false)
    return buildBreakdown(this.state, scope, range, kind)
  }

  async getRecentSessions(
    scope: CodexUsageScope,
    range: CodexUsageRange,
    limit = 12
  ): Promise<CodexUsageSessionRow[]> {
    await this.refresh(false)
    return buildRecentSessions(this.state, scope, range, limit)
  }

  async getAutomationRunUsage(input: AutomationUsageLookupInput): Promise<AutomationRunUsage> {
    await this.whenLoaded()
    return resolveCodexAutomationRunUsage(input, {
      getState: () => this.state,
      refresh: (force) => this.refresh(force),
      isScanning: () => this.getScanState().isScanning
    })
  }
}
