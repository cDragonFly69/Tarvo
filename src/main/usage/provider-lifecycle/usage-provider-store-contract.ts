import type { AgentTokenDay } from '../reporting/token-usage/agent-token-usage'
import type { UsageLogProvider } from '../../../shared/agent-usage/analytics/usage-log-types'
import type { AgentTokenProvider } from '../../../shared/telemetry/schemas/telemetry-agent-token-usage-schema'
import type { UsageScanWorktreeRef } from './usage-provider-contract'
import type { UsageScanProjectionBasis } from '../scan-worker/usage-scan-projection'
import type {
  UsageCacheSplitRequest,
  UsageCacheSplitResult,
  UsageSourceCacheRef
} from '../cache/usage-source-cache-file'

type UsageProviderScanState = {
  enabled: boolean
  lastScanStartedAt: number | null
  lastScanCompletedAt: number | null
  lastScanError: string | null
}

export type UsageProviderStoreState<SourceKey extends string> = {
  schemaVersion: number
  worktreeFingerprint: string | null
  sessions: unknown[]
  dailyAggregates: unknown[]
  scanState: UsageProviderScanState
} & Record<SourceKey, unknown[]>

export type UsageProviderStoreProjection<
  State extends { sessions: unknown[]; dailyAggregates: unknown[] }
> = Pick<State, 'sessions' | 'dailyAggregates'> & { basis?: UsageScanProjectionBasis }

export type UsageProviderStoreLifecycleConfig<
  SourceKey extends string,
  State extends UsageProviderStoreState<SourceKey>,
  DataPresenceKey extends string
> = {
  logTag: string
  usageLogProvider?: UsageLogProvider
  resolveCacheFile: () => string
  createDefaultState: () => State
  normalizeState: (state: State) => State
  parseReport?: (
    text: string,
    parsed?: State,
    integrityVerified?: boolean
  ) => State | Promise<State>
  serializeReport?: (state: State) => string
  readFallbackCache?: (path: string) => Promise<{ state: State; integrityVerified: boolean }>
  providerId?: 'claude'
  sourceKey: SourceKey
  dataPresenceKey: DataPresenceKey
  tokenUsage?: {
    provider: AgentTokenProvider
    selectDays: (state: State) => AgentTokenDay[]
  }
  scan: (
    worktrees: UsageScanWorktreeRef[],
    sourceCache: UsageSourceCacheRef,
    previous?: UsageProviderStoreProjection<State>
  ) => Promise<UsageProviderStoreProjection<State>>
  splitCacheFile: (request: UsageCacheSplitRequest) => Promise<UsageCacheSplitResult>
}

export type PublicUsageProviderScanState<DataPresenceKey extends string> =
  UsageProviderScanState & {
    isScanning: boolean
  } & Record<DataPresenceKey, boolean>
