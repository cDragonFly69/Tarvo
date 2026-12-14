import type {
  ProviderRateLimits,
  RateLimitWindow
} from '../../shared/agent-usage/rate-limits/rate-limit-types'
import type { ClaudeUsageWindowInput } from './providers/claude/claude-usage-window'
import type {
  CodexRateLimitWindowsSnapshot,
  CodexRateWindowSnapshot
} from './providers/codex/codex-rate-limit-window-classification'
import type { RateLimitResetCredits } from './providers/codex/codex-reset-credit-client'
import type { MiniMaxModelList } from './providers/minimax/minimax-fetcher-data'
import type { MiniMaxFetchTransport } from './providers/minimax/minimax-request-context'
import type { ActiveWindowRefreshPlan } from './service/service-types'
import { withResetDescriptions } from './rust-quota-catalog-client'
import {
  callRustQuotaCatalog,
  type RustQuotaCatalogClientOptions
} from './rust-quota-catalog-process'

export async function isSameClaudeUsageWindowViaRust(
  a: RateLimitWindow | null,
  b: RateLimitWindow | null,
  options?: RustQuotaCatalogClientOptions
): Promise<boolean> {
  return callRustQuotaCatalog<boolean>('isSameClaudeUsageWindow', { a, b }, options)
}

export async function isStaleClaudeUsageWindowViaRust(
  previous: RateLimitWindow | null | undefined,
  incoming: RateLimitWindow,
  nowMs: number,
  options?: RustQuotaCatalogClientOptions
): Promise<boolean> {
  return callRustQuotaCatalog<boolean>(
    'isStaleClaudeUsageWindow',
    { previous: previous ?? null, incoming, nowMs },
    options
  )
}

export async function mapClaudeUsageWindowViaRust(
  raw: ClaudeUsageWindowInput | undefined,
  windowMinutes: number,
  options?: RustQuotaCatalogClientOptions
): Promise<RateLimitWindow | null> {
  const mapped = await callRustQuotaCatalog<RateLimitWindow | null>(
    'mapClaudeUsageWindow',
    { raw: raw ?? null, windowMinutes },
    options
  )
  return withResetDescriptions(mapped, 'time-or-weekday')
}

export async function mapClaudeOAuthUsageViaRust(
  payload: unknown,
  nowMs: number,
  options?: RustQuotaCatalogClientOptions
): Promise<ProviderRateLimits> {
  const mapped = await callRustQuotaCatalog<ProviderRateLimits>(
    'mapClaudeOAuthUsage',
    { payload, nowMs },
    options
  )
  return {
    ...mapped,
    session: withResetDescriptions(mapped.session, 'time-or-weekday'),
    weekly: withResetDescriptions(mapped.weekly, 'time-or-weekday'),
    fableWeekly: withResetDescriptions(mapped.fableWeekly ?? null, 'time-or-weekday'),
    monthly: withResetDescriptions(mapped.monthly ?? null, 'time-or-weekday')
  }
}

export async function classifyCodexRateLimitWindowsViaRust(
  snapshot: CodexRateLimitWindowsSnapshot | null | undefined,
  options?: RustQuotaCatalogClientOptions
): Promise<{
  session: (CodexRateWindowSnapshot & { usedPercent: number }) | null
  weekly: (CodexRateWindowSnapshot & { usedPercent: number }) | null
}> {
  return callRustQuotaCatalog(
    'classifyCodexRateLimitWindows',
    { snapshot: snapshot ?? null },
    options
  )
}

export async function mapCodexRpcRateLimitsViaRust(
  wrapper: unknown,
  nowMs: number,
  options?: RustQuotaCatalogClientOptions
): Promise<ProviderRateLimits> {
  const mapped = await callRustQuotaCatalog<ProviderRateLimits>(
    'mapCodexRpcRateLimits',
    { wrapper, nowMs },
    options
  )
  return {
    ...mapped,
    session: withResetDescriptions(mapped.session, 'time-or-weekday'),
    weekly: withResetDescriptions(mapped.weekly, 'time-or-weekday'),
    monthly: withResetDescriptions(mapped.monthly ?? null, 'time-or-weekday')
  }
}

export async function mapCodexBackendUsageViaRust(
  payload: unknown,
  nowMs: number,
  options?: RustQuotaCatalogClientOptions
): Promise<ProviderRateLimits | null> {
  const mapped = await callRustQuotaCatalog<ProviderRateLimits | null>(
    'mapCodexBackendUsage',
    { payload, nowMs },
    options
  )
  if (!mapped) {
    return null
  }
  return {
    ...mapped,
    session: withResetDescriptions(mapped.session, 'time-or-weekday'),
    weekly: withResetDescriptions(mapped.weekly, 'time-or-weekday'),
    monthly: withResetDescriptions(mapped.monthly ?? null, 'time-or-weekday')
  }
}

export async function mapCodexBackendResetCreditsViaRust(
  payload: unknown,
  options?: RustQuotaCatalogClientOptions
): Promise<RateLimitResetCredits | null> {
  return callRustQuotaCatalog<RateLimitResetCredits | null>(
    'mapCodexBackendResetCredits',
    { payload: payload ?? null },
    options
  )
}

export async function parseMiniMaxUsagePayloadViaRust(
  bodyText: string,
  transport: MiniMaxFetchTransport,
  models: MiniMaxModelList,
  nowMs: number,
  options?: RustQuotaCatalogClientOptions
): Promise<ProviderRateLimits> {
  return callRustQuotaCatalog<ProviderRateLimits>(
    'parseMiniMaxUsagePayload',
    { bodyText, transport, models: models ?? null, nowMs },
    options
  )
}

export async function redactMiniMaxSecretViaRust(
  value: string,
  options?: RustQuotaCatalogClientOptions
): Promise<string> {
  return callRustQuotaCatalog<string>('redactMiniMaxSecret', { value }, options)
}

export type ProviderRefreshInput = {
  provider: string
  status: string | null
  checkedAtMs: number | null
  retryAtMs: number | null
  failureKind: string | null
  failureStreak: number
  lastFailureRetryAtMs: number
}

export async function planActiveWindowRefreshViaRust(
  providers: readonly ProviderRefreshInput[],
  nowMs: number,
  options?: RustQuotaCatalogClientOptions
): Promise<ActiveWindowRefreshPlan> {
  return callRustQuotaCatalog<ActiveWindowRefreshPlan>(
    'planActiveWindowRefresh',
    { providers, nowMs },
    options
  )
}

export type InactiveAccountScheduleInput = {
  id: string
  retryAtMs: number | null
}

export type InactiveAccountsRefreshDecision = {
  shouldFetch: boolean
  eligibleAccountIds: string[]
  nextEligibleAtMs: number | null
}

export async function evaluateInactiveAccountsRefreshViaRust(
  accounts: readonly InactiveAccountScheduleInput[],
  lastFetchAtMs: number,
  inFlight: boolean,
  force: boolean,
  nowMs: number,
  options?: RustQuotaCatalogClientOptions
): Promise<InactiveAccountsRefreshDecision> {
  return callRustQuotaCatalog<InactiveAccountsRefreshDecision>(
    'evaluateInactiveAccountsRefresh',
    { accounts, lastFetchAtMs, inFlight, force, nowMs },
    options
  )
}
