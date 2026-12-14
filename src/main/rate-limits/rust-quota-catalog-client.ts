import type {
  ProviderRateLimits,
  RateLimitWindow
} from '../../shared/agent-usage/rate-limits/rate-limit-types'
import type { AgentSessionModelOption } from '../../shared/agent-session/options/model-catalog/agent-session-model-option'
import type { MuseUsageReading } from './providers/muse/muse-usage-response'
import type { OpenCodeGoUsageWindows } from './providers/opencode-go/opencode-go-status-parsing'
import type {
  CursorCurrentPeriodUsage,
  CursorUsageMapping
} from './providers/cursor/cursor-usage-mapping'
import {
  callRustQuotaCatalog,
  type RustQuotaCatalogClientOptions
} from './rust-quota-catalog-process'

export type { RustQuotaCatalogClientOptions }

function formatWindowResetDescription(
  resetsAt: number | null,
  style: 'time-or-weekday' | 'month-day'
): string | null {
  if (resetsAt === null) {
    return null
  }
  const date = new Date(resetsAt)
  if (Number.isNaN(date.getTime())) {
    return null
  }
  if (style === 'month-day') {
    return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
  }
  const isToday = date.toDateString() === new Date().toDateString()
  return isToday
    ? date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
    : date.toLocaleDateString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' })
}

export function withResetDescriptions(
  window: RateLimitWindow | null,
  style: 'time-or-weekday' | 'month-day'
): RateLimitWindow | null {
  if (!window) {
    return null
  }
  return {
    ...window,
    resetDescription: formatWindowResetDescription(window.resetsAt, style)
  }
}

export async function parseAntigravityUsageViaRust(
  stdout: string,
  nowMs: number,
  options?: RustQuotaCatalogClientOptions
): Promise<ProviderRateLimits | null> {
  return callRustQuotaCatalog<ProviderRateLimits | null>(
    'parseAntigravityUsage',
    { stdout, nowMs },
    options
  )
}

export async function parseMuseUsageViaRust(
  stdout: string,
  nowMs: number,
  options?: RustQuotaCatalogClientOptions
): Promise<MuseUsageReading | null> {
  return callRustQuotaCatalog<MuseUsageReading | null>('parseMuseUsage', { stdout, nowMs }, options)
}

export async function parseOpenCodeGoUsageViaRust(
  text: string,
  options?: RustQuotaCatalogClientOptions
): Promise<OpenCodeGoUsageWindows | null> {
  return callRustQuotaCatalog<OpenCodeGoUsageWindows | null>(
    'parseOpenCodeGoUsage',
    { text },
    options
  )
}

export async function parseOpenCodeGoBillingViaRust(
  text: string,
  options?: RustQuotaCatalogClientOptions
): Promise<number | null> {
  return callRustQuotaCatalog<number | null>('parseOpenCodeGoBilling', { text }, options)
}

export async function isOpenCodeGoNoAccessViaRust(
  text: string,
  options?: RustQuotaCatalogClientOptions
): Promise<boolean> {
  return callRustQuotaCatalog<boolean>('isOpenCodeGoNoAccess', { text }, options)
}

export async function mapKimiUsageViaRust(
  payload: unknown,
  nowMs: number,
  options?: RustQuotaCatalogClientOptions
): Promise<ProviderRateLimits> {
  const mapped = await callRustQuotaCatalog<ProviderRateLimits>(
    'mapKimiUsage',
    { payload, nowMs },
    options
  )
  return {
    ...mapped,
    session: withResetDescriptions(mapped.session, 'time-or-weekday'),
    weekly: withResetDescriptions(mapped.weekly, 'time-or-weekday'),
    ...(mapped.monthly !== undefined
      ? { monthly: withResetDescriptions(mapped.monthly, 'time-or-weekday') }
      : {})
  }
}

export async function mapCursorUsageSummaryViaRust(
  payload: unknown,
  options?: RustQuotaCatalogClientOptions
): Promise<CursorUsageMapping> {
  const mapped = await callRustQuotaCatalog<CursorUsageMapping>(
    'mapCursorUsageSummary',
    { payload },
    options
  )
  return {
    ...mapped,
    monthly: withResetDescriptions(mapped.monthly, 'month-day'),
    buckets: mapped.buckets.map((bucket) => ({
      ...bucket,
      resetDescription: formatWindowResetDescription(bucket.resetsAt, 'month-day')
    }))
  }
}

export async function mapCursorCurrentPeriodViaRust(
  payload: unknown,
  options?: RustQuotaCatalogClientOptions
): Promise<CursorCurrentPeriodUsage | null> {
  const mapped = await callRustQuotaCatalog<CursorCurrentPeriodUsage | null>(
    'mapCursorCurrentPeriod',
    { payload },
    options
  )
  if (!mapped) {
    return null
  }
  return {
    ...mapped,
    monthly: withResetDescriptions(mapped.monthly, 'month-day'),
    buckets: mapped.buckets.map((bucket) => ({
      ...bucket,
      resetDescription: formatWindowResetDescription(bucket.resetsAt, 'month-day')
    }))
  }
}

export async function mapCursorLegacyQuotaViaRust(
  payload: unknown,
  options?: RustQuotaCatalogClientOptions
): Promise<RateLimitWindow | null> {
  const mapped = await callRustQuotaCatalog<RateLimitWindow | null>(
    'mapCursorLegacyQuota',
    { payload },
    options
  )
  return withResetDescriptions(mapped, 'month-day')
}

export async function normalizeModelCatalogViaRust(
  models: readonly AgentSessionModelOption[],
  options?: RustQuotaCatalogClientOptions
): Promise<AgentSessionModelOption[]> {
  return callRustQuotaCatalog<AgentSessionModelOption[]>(
    'normalizeModelCatalog',
    { models },
    options
  )
}

export async function mergeModelCatalogViaRust(
  input: {
    discovered: { models: readonly AgentSessionModelOption[]; at: number } | null
    live: { models: readonly AgentSessionModelOption[]; at: number } | null
    configured: { modelId: string; sameModelIds?: string[]; effort?: string } | null
    modelSpecificEfforts?: boolean
  },
  options?: RustQuotaCatalogClientOptions
): Promise<AgentSessionModelOption[]> {
  return callRustQuotaCatalog<AgentSessionModelOption[]>(
    'mergeModelCatalog',
    {
      discovered: input.discovered,
      live: input.live,
      configured: input.configured,
      modelSpecificEfforts: input.modelSpecificEfforts ?? false
    },
    options
  )
}

export async function configuredCatalogChoiceViaRust(
  models: readonly AgentSessionModelOption[],
  configuredModel: string | undefined,
  options?: RustQuotaCatalogClientOptions
): Promise<{ modelId: string; sameModelIds?: string[] } | null> {
  return callRustQuotaCatalog<{ modelId: string; sameModelIds?: string[] } | null>(
    'configuredCatalogChoice',
    { models, configuredModel: configuredModel ?? null },
    options
  )
}
