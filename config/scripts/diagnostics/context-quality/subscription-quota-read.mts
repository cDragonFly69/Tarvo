import { readCodexBackendTokens } from '../../../../src/main/rate-limits/providers/codex/codex-backend-auth.ts'

type QuotaWindow = {
  used_percent: number
  limit_window_seconds: number
  reset_at: number
}
export type SubscriptionQuota = {
  at: string
  plan: string
  allowed: boolean
  primary: QuotaWindow
  secondary: QuotaWindow
}

export async function readSubscriptionQuota(runtimeHome: string): Promise<SubscriptionQuota> {
  const signal = AbortSignal.timeout(20000)
  const tokens = await readCodexBackendTokens({ codexHomePath: runtimeHome }, signal)
  if (!tokens?.accountId) {
    throw new Error('A logged-in ChatGPT subscription is required')
  }
  const response = await fetch('https://chatgpt.com/backend-api/wham/usage', {
    headers: {
      Authorization: `Bearer ${tokens.accessToken}`,
      'ChatGPT-Account-Id': tokens.accountId
    },
    signal
  })
  if (!response.ok) {
    throw new Error(`Subscription quota HTTP ${response.status}`)
  }
  const payload: {
    plan_type: string
    rate_limit: {
      allowed: boolean
      primary_window: QuotaWindow
      secondary_window: QuotaWindow
    }
  } = await response.json()
  if (typeof payload.plan_type !== 'string' || typeof payload.rate_limit?.allowed !== 'boolean') {
    throw new Error('Subscription quota is missing the plan or permission')
  }
  for (const window of [payload.rate_limit.primary_window, payload.rate_limit.secondary_window]) {
    if (
      !window ||
      !Number.isFinite(window.used_percent) ||
      window.used_percent < 0 ||
      window.used_percent > 100 ||
      !Number.isSafeInteger(window.reset_at) ||
      !Number.isSafeInteger(window.limit_window_seconds) ||
      window.limit_window_seconds <= 0
    ) {
      throw new Error('Subscription quota window is invalid')
    }
  }
  return {
    at: new Date().toISOString(),
    plan: payload.plan_type,
    allowed: payload.rate_limit.allowed,
    primary: payload.rate_limit.primary_window,
    secondary: payload.rate_limit.secondary_window
  }
}
