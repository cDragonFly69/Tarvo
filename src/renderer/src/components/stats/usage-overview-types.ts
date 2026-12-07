import type { DailyTotals, TokenBreakdown } from './t3-code/usage-data'
import type { UsageCostDetails } from '../../../../shared/agent-usage/analytics/usage-cost-details'
import type { AntigravityUsageSnapshot } from '../../../../shared/agent-usage/analytics/antigravity-usage-types'
import type {
  DailyTotals as ChartDailyTotals,
  HourlyTotals,
  UsageProviderKind
} from './t3-code/usage-view-types'
import type {
  ClaudeUsageDailyPoint,
  ClaudeUsageScanState,
  ClaudeUsageSummary
} from '../../../../shared/agent-usage/analytics/claude-usage-types'
import type {
  CodexUsageDailyPoint,
  CodexUsageScanState,
  CodexUsageSummary
} from '../../../../shared/agent-usage/analytics/codex-usage-types'
import type {
  OpenCodeUsageDailyPoint,
  OpenCodeUsageScanState,
  OpenCodeUsageSummary
} from '../../../../shared/agent-usage/analytics/opencode-usage-types'
import type {
  MuseUsageDailyPoint,
  MuseUsageScanState,
  MuseUsageSummary
} from '../../../../shared/agent-usage/analytics/muse-usage-types'

export type UsageProviderId = 'claude' | 'codex' | 'opencode' | 'muse' | 'antigravity'
export type UsageProviderFilter = UsageProviderId | 'all'
export type UsageProviderSelection = UsageProviderFilter | ReadonlySet<UsageProviderKind>
export type UsageScope = 'tavro' | 'all'
export type UsageRange = '24h' | '7d' | '30d' | '90d' | 'all'
export type UsageDisplayMetric = 'cost' | 'tokens'

export type UsageOverviewModelRow = {
  records: number
  costDetails?: UsageCostDetails
  daily?: readonly ChartDailyTotals[]
  hourly?: readonly HourlyTotals[]
  key: string
  label: string
  providerId: UsageProviderId
  tokenBreakdown: TokenBreakdown
  tokens: number
  estimatedCostUsd: number | null
  hasInferredPricing: boolean
}

export type UsageProviderOverview = {
  measuredUsageEvents?: number
  missingUsageEvents?: number
  costDetails?: UsageCostDetails
  id: UsageProviderId
  label: string
  enabled: boolean
  isScanning: boolean
  hasData: boolean
  lastScanCompletedAt: number | null
  lastScanError: string | null
  sessions: number
  activityLabel: 'turns' | 'events'
  activityCount: number
  totalTokens: number
  newInputTokens: number
  outputTokens: number
  cacheWriteTokens: number
  cacheTokens: number
  estimatedCostUsd: number | null
  /** The provider priced some of its tokens but not all, so `estimatedCostUsd` understates the bill. */
  hasPartialCost: boolean
  topModel: string | null
  topProject: string | null
}

export type UsageOverviewModel = {
  providers: UsageProviderOverview[]
  enabledProviderCount: number
  dataProviderCount: number
  hasAnyEnabledProvider: boolean
  hasAnyData: boolean
  totalTokens: number
  newInputTokens: number
  outputTokens: number
  cacheWriteTokens: number
  cacheTokens: number
  sessions: number
  estimatedCostUsd: number | null
  hasPartialCost: boolean
  daily: DailyTotals[]
  lastUpdatedAt: number | null
}

export type UsageOverviewInput = {
  antigravity?: {
    scanState: AntigravityUsageSnapshot['scanState'] | null
    summary: AntigravityUsageSnapshot['summary'] | null
    daily: AntigravityUsageSnapshot['daily']
  }
  claude: {
    scanState: ClaudeUsageScanState | null
    summary: ClaudeUsageSummary | null
    daily: ClaudeUsageDailyPoint[]
  }
  codex: {
    scanState: CodexUsageScanState | null
    summary: CodexUsageSummary | null
    daily: CodexUsageDailyPoint[]
  }
  opencode: {
    scanState: OpenCodeUsageScanState | null
    summary: OpenCodeUsageSummary | null
    daily: OpenCodeUsageDailyPoint[]
  }
  muse: {
    scanState: MuseUsageScanState | null
    summary: MuseUsageSummary | null
    daily: MuseUsageDailyPoint[]
  }
}
