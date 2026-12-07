import type {
  CodexUsageSnapshot,
  CodexUsageDailyPoint,
  CodexUsageBreakdownRow
} from './codex-usage-types'
import type { UsageHourlyPoint } from './usage-hourly-types'

export type AntigravityUsageDailyPoint = CodexUsageDailyPoint & { cacheWriteInputTokens: number }
export type AntigravityUsageBreakdownRow = CodexUsageBreakdownRow & {
  cacheWriteInputTokens: number
}

/** Token totals include measured turns only; missing reports are counted separately. */
export type AntigravityUsageSnapshot = Omit<
  CodexUsageSnapshot,
  'scanState' | 'summary' | 'daily' | 'modelBreakdown' | 'projectBreakdown' | 'hourly'
> & {
  hourly?: UsageHourlyPoint<AntigravityUsageDailyPoint>[]
  daily: AntigravityUsageDailyPoint[]
  modelBreakdown: AntigravityUsageBreakdownRow[]
  projectBreakdown: AntigravityUsageBreakdownRow[]
  scanState: Omit<CodexUsageSnapshot['scanState'], 'hasAnyCodexData'> & {
    hasAnyAntigravityData: boolean
  }
  summary: Omit<CodexUsageSnapshot['summary'], 'hasAnyCodexData'> & {
    hasAnyAntigravityData: boolean
    missingUsageEvents: number
    measuredUsageEvents: number
    cacheWriteInputTokens: number
  }
}
