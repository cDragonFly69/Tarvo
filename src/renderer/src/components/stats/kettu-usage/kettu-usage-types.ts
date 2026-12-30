import type { UsageBillingBreakdownModel } from '../../../../../shared/agent-usage/analytics/usage-billing-breakdown'
import type {
  UsageBillingSource,
  UsageLogEntry
} from '../../../../../shared/agent-usage/analytics/usage-log-types'
import type { UsageBillingContext } from '../../../../../shared/agent-usage/analytics/usage-billing-classification'
import type { UsageBillingSourceFilter } from '../../../../../shared/agent-usage/analytics/usage-billing-types'
import type { HourlyTotals } from '../t3-code/usage-view-types'
import type {
  UsageOverviewModel,
  UsageOverviewModelRow,
  UsageProviderId,
  UsageScope
} from '../usage-overview-types'

export type KettuUsageTab = 'usage' | 'quota'
export type KettuUsageSubView = 'overview' | 'log' | 'skills'
export type KettuUsageMetric = 'tokens' | 'requests' | 'cost'
export type KettuUsageRange = 'today' | '7d' | '30d' | '90d' | 'all' | 'custom'
export type KettuBreakdownGroup = 'model' | 'billing' | 'agent' | 'type'

export type KettuUsageFilters = {
  range: KettuUsageRange
  billingSource: UsageBillingSourceFilter
  billingEntityKey: string
  agent: UsageProviderId | 'all'
  model: string | null
  scope: UsageScope
  customStart: string
  customEnd: string
}

export type KettuTokenParts = {
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
}

export type KettuTrendSeriesValue = {
  tokens: number
  requests: number
  cost: number
}

export type KettuTrendBar = {
  key: string
  label: string
  shortLabel: string
  fromMs: number
  isWeekend: boolean
  isToday: boolean
  isFuture: boolean
  tokens: number
  requests: number
  cost: number
  bySeries: Record<string, KettuTrendSeriesValue>
}

export type KettuHeroDay = {
  dayKey: string
  tokens: number
  requests: number
  cost: number | null
}

export type KettuHeroTileSummary = {
  todayKey: string
  todayTokens: number
  last30Tokens: number
  last30Cost: number | null
  days: KettuHeroDay[]
}

export type KettuBreakdownItem = {
  key: string
  label: string
  detail?: string
  mono?: boolean
  color: string
  tokens: number
  requests: number
  cost: number | null
  share: number
  billing?: UsageBillingSource
}

export type KettuHeatmapCell = {
  dayKey: string
  dateMs: number
  tokens: number
  requests: number
  cost: number
  level: 0 | 1 | 2 | 3 | 4
  inRange: boolean
  isToday: boolean
  isFuture: boolean
}

export type KettuHeatmapModel = {
  cells: KettuHeatmapCell[]
  weeks: number
  activeDays: number
  totalDays: number
  dailyAverage: number | null
  currentStreak: number
  longestStreak: number
  longestStreakFrom: string | null
  longestStreakTo: string | null
  busiestWeekday: { weekday: number; share: number } | null
  hasOutOfRangeData: boolean
}

export type KettuTimeOfDayModel = {
  hours: { hour: number; tokens: number; requests: number; cost: number }[]
  peakHour: number | null
  busiestWindow: { startHour: number; share: number } | null
  quietestHour: number | null
}

export type KettuKpiSummary = {
  tokens: number
  requests: number
  cost: number | null
  hasPartialCost: boolean
  activePeriods: number
  totalPeriods: number
  periodUnit: 'hour' | 'day'
  tokensDelta: number | null
  requestsDelta: number | null
  costDelta: number | null
  tokensSeries: number[]
  requestsSeries: number[]
  costSeries: number[]
  sparkLabels: string[]
  cacheShare: number | null
  parts: KettuTokenParts
}

export type KettuUsageViewModel = {
  window: { startMs: number; endMs: number; startDay: string; endDay: string }
  heroTile: KettuHeroTileSummary
  kpis: KettuKpiSummary
  trend: {
    unit: 'hour' | 'day'
    bars: KettuTrendBar[]
    seriesIds: UsageProviderId[]
    seriesTotals: Record<string, KettuTrendSeriesValue>
    averageTokens: number
    averageRequests: number
    averageCost: number
  }
  breakdown: Record<KettuBreakdownGroup, KettuBreakdownItem[]>
  heatmap: KettuHeatmapModel
  timeOfDay: KettuTimeOfDayModel
  billing: UsageBillingBreakdownModel
  hasFilteredBillingOrModel: boolean
}

export type BuildKettuUsageInput = {
  overview: UsageOverviewModel
  modelRows: readonly UsageOverviewModelRow[]
  hourly: readonly HourlyTotals[]
  logRows: readonly UsageLogEntry[]
  billingContext: UsageBillingContext
  filters: KettuUsageFilters
  now: number
}
