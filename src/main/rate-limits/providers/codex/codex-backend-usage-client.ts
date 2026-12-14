import type { ProviderRateLimits } from '../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { cancelUnreadResponseBody } from '../../../lib/unread-response-body'
import { abortSignalWithTimeout } from '../../../lib/abort-signal-with-timeout'
import {
  CODEX_BACKEND_TIMEOUT_MS,
  getCodexBackendAuthHeaders,
  type CodexBackendRequest
} from './codex-backend-auth'
import type { CodexRateLimitFetchOptions } from './codex-rate-limit-fetch-options'
import { mapCodexBackendUsageViaRust } from '../../rust-quota-aggregation-client'

const CODEX_USAGE_URL = 'https://chatgpt.com/backend-api/wham/usage'

type BackendUsageResponse = Record<string, unknown>

export async function fetchCodexRateLimitsViaBackend(
  request: CodexBackendRequest,
  options?: CodexRateLimitFetchOptions
): Promise<ProviderRateLimits | null> {
  const signal = abortSignalWithTimeout(options?.signal, CODEX_BACKEND_TIMEOUT_MS)
  const headers = await getCodexBackendAuthHeaders(options, signal)
  if (!headers || signal.aborted) {
    return null
  }
  return requestCodexBackendUsage(request, headers, signal)
}

/** One usage GET with resolved auth headers; null when the response has no usable reading. */
export async function requestCodexBackendUsage(
  request: CodexBackendRequest,
  headers: Record<string, string>,
  signal: AbortSignal
): Promise<ProviderRateLimits | null> {
  const response = await request(CODEX_USAGE_URL, { headers, signal })
  if (!response.ok) {
    await cancelUnreadResponseBody(response)
    if (response.status === 401) {
      return {
        provider: 'codex',
        session: null,
        weekly: null,
        updatedAt: Date.now(),
        error: `GET ${CODEX_USAGE_URL} failed: 401 Unauthorized`,
        status: 'error',
        usageMetadata: { source: 'web', failureKind: 'stale-token' }
      }
    }
    return null
  }
  const payload = (await response.json()) as BackendUsageResponse
  return mapCodexBackendUsageViaRust(payload, Date.now())
}

export async function supplementCodexUsageWindows(
  limits: ProviderRateLimits,
  request: CodexBackendRequest,
  options?: CodexRateLimitFetchOptions
): Promise<ProviderRateLimits> {
  // Why: app-servers that omit individualLimit report no window for spend-capped seats (#8664).
  if (options?.signal?.aborted || limits.status !== 'ok' || limits.session || limits.monthly) {
    return limits
  }
  try {
    const backend = await fetchCodexRateLimitsViaBackend(request, options)
    if (backend?.status !== 'ok') {
      return limits
    }
    const rateLimitResetCredits = backend.rateLimitResetCredits ?? limits.rateLimitResetCredits
    const planType = backend.planType ?? limits.planType
    if (!backend.session) {
      const monthly = limits.weekly ? null : backend.monthly
      return !monthly &&
        rateLimitResetCredits === limits.rateLimitResetCredits &&
        planType === limits.planType
        ? limits
        : { ...limits, monthly, rateLimitResetCredits, planType }
    }
    return {
      ...limits,
      session: backend.session,
      weekly: backend.weekly ?? limits.weekly,
      planType,
      ...(rateLimitResetCredits !== undefined ? { rateLimitResetCredits } : {}),
      updatedAt: backend.updatedAt
    }
  } catch {
    return limits
  }
}
