import { codexOpenCodeTokenDays } from '../usage/reporting/token-usage/agent-token-usage'
import { join } from 'node:path'
import type {
  OpenCodeUsageBreakdownKind,
  OpenCodeUsageBreakdownRow,
  OpenCodeUsageDailyPoint,
  OpenCodeUsageRange,
  OpenCodeUsageScope,
  OpenCodeUsageSessionRow,
  OpenCodeUsageSnapshot,
  OpenCodeUsageSummary
} from '../../shared/agent-usage/analytics/opencode-usage-types'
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
import { openCodeUsageAggregation } from './opencode-usage-aggregation'
import type {
  OpenCodeUsageDailyAggregate,
  OpenCodeUsageAttributedEvent,
  OpenCodeUsagePersistedState,
  OpenCodeUsageSession
} from './types'
import { openCodeUsageProvider } from './opencode-usage-provider'
import { getDefaultState, normalizePersistedState } from './persisted-state-normalization'
import {
  filterDailyAggregatesByScopeAndRange,
  filterSessionsByScopeAndRange
} from './scope-range-filter'
import {
  buildOpenCodeUsageBreakdownRows,
  buildOpenCodeUsageDailyPoints,
  buildOpenCodeUsageRecentSessions,
  buildOpenCodeUsageSummary
} from './snapshot-rollups'
import { UsageProviderStoreLifecycle } from '../usage/provider-lifecycle/usage-provider-store-lifecycle'
import { splitUsageCacheFileViaWorker } from '../usage/scan-worker/usage-scan-worker-spawn'

const EMPTY_HOUR: Omit<OpenCodeUsageDailyPoint, 'day'> = {
  inputTokens: 0,
  cachedInputTokens: 0,
  cacheWriteInputTokens: 0,
  outputTokens: 0,
  reasoningOutputTokens: 0,
  totalTokens: 0,
  estimatedCostUsd: 0,
  hasUnpricedUsage: false
}

export class OpenCodeUsageStore extends UsageProviderStoreLifecycle<
  'processedDatabases',
  OpenCodeUsagePersistedState,
  'hasAnyOpenCodeData'
> {
  private readonly snapshots = new UsageSnapshotCache<OpenCodeUsageSnapshot>()

  constructor(host: UsageStoreHost) {
    super(host, {
      tokenUsage: {
        provider: 'opencode',
        selectDays: (state) => codexOpenCodeTokenDays(state.dailyAggregates)
      },
      logTag: '[opencode-usage]',
      usageLogProvider: 'opencode',
      resolveCacheFile: () => join(host.userDataPath, 'tavro-opencode-usage.json'),
      createDefaultState: getDefaultState,
      normalizeState: normalizePersistedState,
      sourceKey: 'processedDatabases',
      dataPresenceKey: 'hasAnyOpenCodeData',
      scan: openCodeUsageProvider.scan,
      splitCacheFile: splitUsageCacheFileViaWorker
    })
  }

  getSnapshot(
    scope: OpenCodeUsageScope,
    range: OpenCodeUsageRange,
    recentSessionLimit = 10,
    untilTime?: string
  ): OpenCodeUsageSnapshot {
    const window = range === '24h' ? createUsageTimeWindow(untilTime) : undefined
    const snapshot = this.snapshots.read(
      this.state,
      usageSnapshotKey(scope, range, recentSessionLimit, window),
      () => this.buildSnapshot(scope, range, recentSessionLimit, window)
    )
    return { ...snapshot, scanState: this.getScanState() }
  }

  private buildSnapshot(
    scope: OpenCodeUsageScope,
    range: OpenCodeUsageRange,
    recentSessionLimit: number,
    window: UsageTimeWindow | undefined
  ): OpenCodeUsageSnapshot {
    const events = window ? usageEventsInWindow(this.state.sessions, scope, window) : []
    const projection = window ? openCodeUsageAggregation.aggregate(events, 'sessions') : undefined
    const daily = projection?.dailyAggregates ?? this.getFilteredDaily(scope, range)
    const sessions = projection?.sessions ?? this.getFilteredSessions(scope, range)
    const buildHourly = window
      ? (selected: Omit<OpenCodeUsageAttributedEvent, 'cwd'>[]) =>
          usageHourlyPoints(
            selected,
            window,
            (hourlyEvents, dayFor) =>
              buildOpenCodeUsageDailyPoints(
                openCodeUsageAggregation.aggregate(hourlyEvents, 'daily', dayFor).dailyAggregates
              ),
            EMPTY_HOUR
          )
      : undefined
    return {
      window,
      hourly: buildHourly?.(events),
      hourlyUnavailable:
        window !== undefined &&
        this.state.sessions.some(
          (session) =>
            session.hourlyUnavailable &&
            Date.parse(session.lastTimestamp) >= Date.parse(window.sinceTime) &&
            (scope === 'all' || session.locationBreakdown.some((row) => row.worktreeId !== null))
        ),
      scanState: this.getScanState(),
      summary: buildOpenCodeUsageSummary(scope, range, daily, sessions),
      daily: buildOpenCodeUsageDailyPoints(daily),
      modelBreakdown: withUsageModelSeries(
        buildOpenCodeUsageBreakdownRows('model', daily, sessions),
        daily,
        events,
        buildOpenCodeUsageDailyPoints,
        buildHourly
      ),
      projectBreakdown: buildOpenCodeUsageBreakdownRows('project', daily, sessions),
      recentSessions: buildOpenCodeUsageRecentSessions(sessions, recentSessionLimit)
    }
  }

  async getSummary(
    scope: OpenCodeUsageScope,
    range: OpenCodeUsageRange
  ): Promise<OpenCodeUsageSummary> {
    await this.refresh(false)
    return this.buildSummary(scope, range)
  }

  private buildSummary(scope: OpenCodeUsageScope, range: OpenCodeUsageRange): OpenCodeUsageSummary {
    return buildOpenCodeUsageSummary(
      scope,
      range,
      this.getFilteredDaily(scope, range),
      this.getFilteredSessions(scope, range)
    )
  }

  async getDaily(
    scope: OpenCodeUsageScope,
    range: OpenCodeUsageRange
  ): Promise<OpenCodeUsageDailyPoint[]> {
    await this.refresh(false)
    return this.buildDaily(scope, range)
  }

  private buildDaily(
    scope: OpenCodeUsageScope,
    range: OpenCodeUsageRange
  ): OpenCodeUsageDailyPoint[] {
    return buildOpenCodeUsageDailyPoints(this.getFilteredDaily(scope, range))
  }

  async getBreakdown(
    scope: OpenCodeUsageScope,
    range: OpenCodeUsageRange,
    kind: OpenCodeUsageBreakdownKind
  ): Promise<OpenCodeUsageBreakdownRow[]> {
    await this.refresh(false)
    return this.buildBreakdown(scope, range, kind)
  }

  private buildBreakdown(
    scope: OpenCodeUsageScope,
    range: OpenCodeUsageRange,
    kind: OpenCodeUsageBreakdownKind
  ): OpenCodeUsageBreakdownRow[] {
    return buildOpenCodeUsageBreakdownRows(
      kind,
      this.getFilteredDaily(scope, range),
      this.getFilteredSessions(scope, range)
    )
  }

  async getRecentSessions(
    scope: OpenCodeUsageScope,
    range: OpenCodeUsageRange,
    limit = 10
  ): Promise<OpenCodeUsageSessionRow[]> {
    await this.refresh(false)
    return this.buildRecentSessions(scope, range, limit)
  }

  private buildRecentSessions(
    scope: OpenCodeUsageScope,
    range: OpenCodeUsageRange,
    limit = 10
  ): OpenCodeUsageSessionRow[] {
    return buildOpenCodeUsageRecentSessions(this.getFilteredSessions(scope, range), limit)
  }

  private getFilteredDaily(
    scope: OpenCodeUsageScope,
    range: OpenCodeUsageRange
  ): OpenCodeUsageDailyAggregate[] {
    if (range === '24h') {
      return openCodeUsageAggregation.aggregate(
        usageEventsInWindow(this.state.sessions, scope),
        'daily'
      ).dailyAggregates
    }
    return filterDailyAggregatesByScopeAndRange(this.state.dailyAggregates, scope, range)
  }

  private getFilteredSessions(
    scope: OpenCodeUsageScope,
    range: OpenCodeUsageRange
  ): OpenCodeUsageSession[] {
    if (range === '24h') {
      return openCodeUsageAggregation.aggregate(
        usageEventsInWindow(this.state.sessions, scope),
        'sessions'
      ).sessions
    }
    return filterSessionsByScopeAndRange(this.state.sessions, scope, range)
  }
}
