import { join } from 'node:path'
import type {
  MuseUsageBreakdownKind,
  MuseUsageBreakdownRow,
  MuseUsageDailyPoint,
  MuseUsageRange,
  MuseUsageScope,
  MuseUsageSessionRow,
  MuseUsageSnapshot,
  MuseUsageSummary
} from '../../shared/agent-usage/analytics/muse-usage-types'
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
import { museUsageAggregation } from './muse-usage-aggregation'
import { UsageProviderStoreLifecycle } from '../usage/provider-lifecycle/usage-provider-store-lifecycle'
import { splitUsageCacheFileViaWorker } from '../usage/scan-worker/usage-scan-worker-spawn'
import {
  filterUsageDaily,
  filterUsageSessions
} from '../usage/reporting/range-query/usage-scope-filters'
import { museUsageProvider } from './muse-usage-provider'
import { getDefaultMuseUsageState, normalizeMuseUsageState } from './persisted-state-normalization'
import {
  buildMuseUsageBreakdownRows,
  buildMuseUsageDailyPoints,
  buildMuseUsageRecentSessions,
  buildMuseUsageSummary
} from './snapshot-rollups'
import type { MuseUsageDailyAggregate, MuseUsagePersistedState, MuseUsageSession } from './types'

const EMPTY_HOUR: Omit<MuseUsageDailyPoint, 'day'> = {
  inputTokens: 0,
  cachedInputTokens: 0,
  outputTokens: 0,
  reasoningOutputTokens: 0,
  totalTokens: 0
}

export class MuseUsageStore extends UsageProviderStoreLifecycle<
  'processedFiles',
  MuseUsagePersistedState,
  'hasAnyMuseData'
> {
  private readonly snapshots = new UsageSnapshotCache<MuseUsageSnapshot>()

  constructor(host: UsageStoreHost) {
    super(host, {
      logTag: '[muse-usage]',
      usageLogProvider: 'muse',
      resolveCacheFile: () => join(host.userDataPath, 'tavro-muse-usage.json'),
      createDefaultState: getDefaultMuseUsageState,
      normalizeState: normalizeMuseUsageState,
      sourceKey: 'processedFiles',
      dataPresenceKey: 'hasAnyMuseData',
      scan: museUsageProvider.scan,
      splitCacheFile: splitUsageCacheFileViaWorker
    })
  }

  getSnapshot(
    scope: MuseUsageScope,
    range: MuseUsageRange,
    recentSessionLimit = 10,
    untilTime?: string
  ): MuseUsageSnapshot {
    const window = range === '24h' ? createUsageTimeWindow(untilTime) : undefined
    const snapshot = this.snapshots.read(
      this.state,
      usageSnapshotKey(scope, range, recentSessionLimit, window),
      () => this.buildSnapshot(scope, range, recentSessionLimit, window)
    )
    return { ...snapshot, scanState: this.getScanState() }
  }

  private buildSnapshot(
    scope: MuseUsageScope,
    range: MuseUsageRange,
    recentSessionLimit: number,
    window: UsageTimeWindow | undefined
  ): MuseUsageSnapshot {
    const events = window ? usageEventsInWindow(this.state.sessions, scope, window) : []
    const projection = window ? museUsageAggregation.aggregate(events, 'sessions') : undefined
    const daily = projection?.dailyAggregates ?? this.getFilteredDaily(scope, range)
    const sessions = projection?.sessions ?? this.getFilteredSessions(scope, range)
    const buildHourly = window
      ? (selected: typeof events) =>
          usageHourlyPoints(
            selected,
            window,
            (hourlyEvents, dayFor) =>
              buildMuseUsageDailyPoints(
                museUsageAggregation.aggregate(hourlyEvents, 'daily', dayFor).dailyAggregates
              ),
            EMPTY_HOUR
          )
      : undefined
    return {
      window,
      hourly: buildHourly?.(events),
      scanState: this.getScanState(),
      summary: buildMuseUsageSummary(scope, range, daily, sessions),
      daily: buildMuseUsageDailyPoints(daily),
      modelBreakdown: withUsageModelSeries(
        buildMuseUsageBreakdownRows('model', scope, daily, sessions),
        daily,
        events,
        buildMuseUsageDailyPoints,
        buildHourly
      ),
      projectBreakdown: buildMuseUsageBreakdownRows('project', scope, daily, sessions),
      recentSessions: buildMuseUsageRecentSessions(sessions, recentSessionLimit)
    }
  }

  async getSummary(scope: MuseUsageScope, range: MuseUsageRange): Promise<MuseUsageSummary> {
    await this.refresh(false)
    return this.buildSummary(scope, range)
  }

  async getDaily(scope: MuseUsageScope, range: MuseUsageRange): Promise<MuseUsageDailyPoint[]> {
    await this.refresh(false)
    return buildMuseUsageDailyPoints(this.getFilteredDaily(scope, range))
  }

  async getBreakdown(
    scope: MuseUsageScope,
    range: MuseUsageRange,
    kind: MuseUsageBreakdownKind
  ): Promise<MuseUsageBreakdownRow[]> {
    await this.refresh(false)
    return this.buildBreakdown(scope, range, kind)
  }

  async getRecentSessions(
    scope: MuseUsageScope,
    range: MuseUsageRange,
    limit = 10
  ): Promise<MuseUsageSessionRow[]> {
    await this.refresh(false)
    return buildMuseUsageRecentSessions(this.getFilteredSessions(scope, range), limit)
  }

  private buildSummary(scope: MuseUsageScope, range: MuseUsageRange): MuseUsageSummary {
    return buildMuseUsageSummary(
      scope,
      range,
      this.getFilteredDaily(scope, range),
      this.getFilteredSessions(scope, range)
    )
  }

  private buildBreakdown(
    scope: MuseUsageScope,
    range: MuseUsageRange,
    kind: MuseUsageBreakdownKind
  ): MuseUsageBreakdownRow[] {
    return buildMuseUsageBreakdownRows(
      kind,
      scope,
      this.getFilteredDaily(scope, range),
      this.getFilteredSessions(scope, range)
    )
  }

  private getFilteredDaily(
    scope: MuseUsageScope,
    range: MuseUsageRange
  ): MuseUsageDailyAggregate[] {
    if (range === '24h') {
      return museUsageAggregation.aggregate(
        usageEventsInWindow(this.state.sessions, scope),
        'daily'
      ).dailyAggregates
    }
    return filterUsageDaily(this.state.dailyAggregates, scope, range)
  }

  private getFilteredSessions(scope: MuseUsageScope, range: MuseUsageRange): MuseUsageSession[] {
    if (range === '24h') {
      return museUsageAggregation.aggregate(
        usageEventsInWindow(this.state.sessions, scope),
        'sessions'
      ).sessions
    }
    return filterUsageSessions(this.state.sessions, scope, range)
  }
}
