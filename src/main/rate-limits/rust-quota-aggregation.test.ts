import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  isSameClaudeUsageWindow,
  isStaleClaudeUsageWindow,
  mapClaudeUsageWindow
} from './providers/claude/claude-usage-window'
import { classifyCodexRateLimitWindows } from './providers/codex/codex-rate-limit-window-classification'
import { mapCodexRpcRateLimits } from './providers/codex/codex-rpc-rate-limit-mapper'
import { mapBackendRateLimitResetCredits } from './providers/codex/codex-reset-credit-client'
import { redactMiniMaxSecret } from './providers/minimax/minimax-request-context'
import {
  classifyCodexRateLimitWindowsViaRust,
  evaluateInactiveAccountsRefreshViaRust,
  isSameClaudeUsageWindowViaRust,
  isStaleClaudeUsageWindowViaRust,
  mapClaudeOAuthUsageViaRust,
  mapClaudeUsageWindowViaRust,
  mapCodexBackendResetCreditsViaRust,
  mapCodexBackendUsageViaRust,
  mapCodexRpcRateLimitsViaRust,
  parseMiniMaxUsagePayloadViaRust,
  planActiveWindowRefreshViaRust,
  redactMiniMaxSecretViaRust
} from './rust-quota-aggregation-client'

const rustBinaryPath = join(
  process.cwd(),
  'native/tavro-rust/.build',
  `${process.platform}-${process.arch}`,
  process.platform === 'win32' ? 'tavro-rust.exe' : 'tavro-rust'
)

const hasRustBinary = existsSync(rustBinaryPath)

describe('RustQuotaCatalogClient 7.2 explicit failure', () => {
  it('fails explicitly when tavro-rust binary is missing without falling back to TS', async () => {
    await expect(
      parseMiniMaxUsagePayloadViaRust('{}', 'api-key', 'MiniMax-M1', 1000, {
        executable: '/nonexistent/tavro-rust-binary'
      })
    ).rejects.toThrow()
  })
})

describe.runIf(hasRustBinary)('RustQuotaCatalogClient 7.2 real tavro-rust E2E & parity', () => {
  it('matches TS Claude 60s cross-window tolerance and monotonic anti-rollback semantics', async () => {
    const now = 1_999_999_000_000
    const prev = {
      usedPercent: 42,
      windowMinutes: 300,
      resetsAt: 2_000_000_000_000,
      resetDescription: null
    }
    const lowerWithin60s = {
      usedPercent: 40,
      windowMinutes: 300,
      resetsAt: 2_000_000_060_000,
      resetDescription: null
    }
    const higherWithin60s = {
      usedPercent: 45,
      windowMinutes: 300,
      resetsAt: 2_000_000_050_000,
      resetDescription: null
    }
    const samePercentWithin60s = {
      usedPercent: 42,
      windowMinutes: 300,
      resetsAt: 2_000_000_060_000,
      resetDescription: null
    }

    expect(
      await isSameClaudeUsageWindowViaRust(prev, samePercentWithin60s, {
        executable: rustBinaryPath
      })
    ).toBe(isSameClaudeUsageWindow(prev, samePercentWithin60s))

    expect(
      await isStaleClaudeUsageWindowViaRust(prev, lowerWithin60s, now, {
        executable: rustBinaryPath
      })
    ).toBe(isStaleClaudeUsageWindow(prev, lowerWithin60s, now))
    expect(isStaleClaudeUsageWindow(prev, lowerWithin60s, now)).toBe(true)

    expect(
      await isStaleClaudeUsageWindowViaRust(prev, higherWithin60s, now, {
        executable: rustBinaryPath
      })
    ).toBe(isStaleClaudeUsageWindow(prev, higherWithin60s, now))
    expect(isStaleClaudeUsageWindow(prev, higherWithin60s, now)).toBe(false)

    const rawWindow = { utilization: 65.5, resets_at: 1_790_000_000 }
    const rustWindow = await mapClaudeUsageWindowViaRust(rawWindow, 300, {
      executable: rustBinaryPath
    })
    expect(rustWindow).toEqual(mapClaudeUsageWindow(rawWindow, 300))

    const oauth = await mapClaudeOAuthUsageViaRust(
      {
        five_hour: { utilization: 25, resets_at: '2026-12-14T12:00:00Z' },
        seven_day: { utilization: 50, resets_at: '2026-12-20T00:00:00Z' },
        extra_usage: { is_enabled: true, monthly_limit: 5000, used_credits: 1250 }
      },
      1234,
      { executable: rustBinaryPath }
    )
    expect(oauth.status).toBe('ok')
    expect(oauth.session?.usedPercent).toBe(25)
    expect(oauth.weekly?.usedPercent).toBe(50)
    expect(oauth.monthly).toBeNull()
    expect(oauth.extraUsage).toMatchObject({
      unit: 'currency',
      spendLimit: 50,
      spent: 12.5,
      balance: 37.5,
      spentPercent: 25
    })
  })

  it('matches TS Codex RPC and backend window classification and credit mapping', async () => {
    const snapshot = {
      primary: { usedPercent: 35, windowDurationMins: 10079, resetsAt: 1_790_000_000 },
      secondary: { usedPercent: 12.5, windowDurationMins: 301, resetsAt: 1_789_900_000 },
      credits: { hasCredits: true, unlimited: false, balance: '14.5' },
      planType: 'pro'
    }
    const rpcWrapper = {
      rateLimits: snapshot,
      rateLimitResetCredits: {
        availableCount: 2,
        totalEarnedCount: 5,
        credits: [{ status: 'Available', expiresAt: 1_791_000_000 }]
      }
    }

    expect(
      await classifyCodexRateLimitWindowsViaRust(snapshot, { executable: rustBinaryPath })
    ).toEqual(classifyCodexRateLimitWindows(snapshot))

    const rustRpc = await mapCodexRpcRateLimitsViaRust(rpcWrapper, 1234, {
      executable: rustBinaryPath
    })
    const tsRpc = mapCodexRpcRateLimits(rpcWrapper)
    expect({ ...rustRpc, updatedAt: 0 }).toEqual({ ...tsRpc, updatedAt: 0 })

    const backendPayload = {
      plan_type: 'plus',
      rate_limit: {
        primary_window: { used_percent: 20, limit_window_seconds: 18000, reset_at: 1_790_000_000 },
        secondary_window: {
          used_percent: 45,
          limit_window_seconds: 604800,
          reset_at: 1_790_500_000
        }
      },
      rate_limit_reset_credits: {
        available_count: 1,
        total_earned_count: 3,
        credits: [{ status: 'available', expires_at: '2026-12-20T00:00:00Z', granted_at: null }]
      }
    }
    const rustBackend = await mapCodexBackendUsageViaRust(backendPayload, 5678, {
      executable: rustBinaryPath
    })
    expect(rustBackend?.session?.usedPercent).toBe(20)
    expect(rustBackend?.weekly?.usedPercent).toBe(45)
    expect(rustBackend?.planType).toBe('plus')
    expect(rustBackend?.rateLimitResetCredits).toEqual(
      mapBackendRateLimitResetCredits(backendPayload.rate_limit_reset_credits)
    )
    expect(
      await mapCodexBackendResetCreditsViaRust(backendPayload.rate_limit_reset_credits, {
        executable: rustBinaryPath
      })
    ).toEqual(mapBackendRateLimitResetCredits(backendPayload.rate_limit_reset_credits))
  })

  it('handles MiniMax 1004 status code, model filtering, and secret redaction', async () => {
    const expiredBody = JSON.stringify({
      base_resp: { status_code: 1004, status_msg: 'token expired' }
    })
    const expired = await parseMiniMaxUsagePayloadViaRust(
      expiredBody,
      'session-cookie-jar',
      'MiniMax-M1',
      1000,
      { executable: rustBinaryPath }
    )
    expect(expired.status).toBe('error')
    expect(expired.usageMetadata?.failureKind).toBe('stale-token')
    expect(expired.usageMetadata?.credentialSource).toBe('session-cookie')

    const rawSecret = 'Cookie: _token=secret123; _abck=xyz\n_token : "abc"'
    expect(await redactMiniMaxSecretViaRust(rawSecret, { executable: rustBinaryPath })).toBe(
      redactMiniMaxSecret(rawSecret)
    )

    const okBody = JSON.stringify({
      base_resp: { status_code: 0 },
      model_remains: [
        {
          model_name: 'MiniMax-Text-01',
          current_interval_remaining_percent: 90,
          start_time: 1000,
          end_time: 2000
        },
        {
          model_name: 'MiniMax-M1',
          current_interval_remaining_percent: 39.5,
          start_time: 1000,
          end_time: 5000,
          current_weekly_remaining_percent: 75,
          weekly_remains_time: 10000
        }
      ]
    })
    const ok = await parseMiniMaxUsagePayloadViaRust(okBody, 'api-key', ['MiniMax-M1'], 2000, {
      executable: rustBinaryPath
    })
    expect(ok.status).toBe('ok')
    expect(ok.session?.usedPercent).toBe(61)
    expect(ok.weekly?.usedPercent).toBe(25)
    expect(ok.weekly?.resetsAt).toBe(12000)
  })

  it('computes multi-account cooldown debounce and Retry-After scheduling', async () => {
    const now = 200_000
    const plan = await planActiveWindowRefreshViaRust(
      [
        {
          provider: 'claude',
          status: 'error',
          checkedAtMs: now - 40_000,
          retryAtMs: now + 15_000,
          failureKind: 'rate-limited',
          failureStreak: 1,
          lastFailureRetryAtMs: now - 40_000
        },
        {
          provider: 'codex',
          status: 'error',
          checkedAtMs: now - 40_000,
          retryAtMs: null,
          failureKind: 'network',
          failureStreak: 2,
          lastFailureRetryAtMs: now - 45_000
        },
        {
          provider: 'grok',
          status: 'error',
          checkedAtMs: now - 40_000,
          retryAtMs: null,
          failureKind: 'network',
          failureStreak: 1,
          lastFailureRetryAtMs: now - 35_000
        }
      ],
      now,
      { executable: rustBinaryPath }
    )
    expect(plan).toEqual({ kind: 'providers', providers: ['grok'] })

    const debounced = await evaluateInactiveAccountsRefreshViaRust(
      [
        { id: 'acc-1', retryAtMs: now + 5_000 },
        { id: 'acc-2', retryAtMs: null }
      ],
      now - 30_000,
      false,
      false,
      now,
      { executable: rustBinaryPath }
    )
    expect(debounced.shouldFetch).toBe(false)
    expect(debounced.nextEligibleAtMs).toBe(now + 30_000)

    const ready = await evaluateInactiveAccountsRefreshViaRust(
      [
        { id: 'acc-1', retryAtMs: now + 5_000 },
        { id: 'acc-2', retryAtMs: null }
      ],
      now - 60_000,
      false,
      false,
      now,
      { executable: rustBinaryPath }
    )
    expect(ready).toEqual({
      shouldFetch: true,
      eligibleAccountIds: ['acc-2'],
      nextEligibleAtMs: now + 5_000
    })
  })
})
