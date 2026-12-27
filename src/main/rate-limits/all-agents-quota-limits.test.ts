import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { supportsSessionAccountUsage } from '../../shared/agent-session/lifecycle/accounts/agent-session-account-usage'
import {
  LOCAL_EXECUTION_HOST_ID,
  toSshExecutionHostId
} from '../../shared/execution-host/execution-host'
import {
  agentToRateLimitProvider,
  findQuotaReserveWindow,
  readAgentRateLimits
} from '../../shared/agent-usage/rate-limits/agent-rate-limit-lookup'
import { createEmptyRateLimitState } from '../../shared/agent-usage/rate-limits/rate-limit-state-factory'
import type { ProviderRateLimits } from '../../shared/agent-usage/rate-limits/rate-limit-types'
import {
  antigravityFailureReading,
  parseAntigravityResetCountdownMs,
  parseAntigravityUsageError
} from './providers/antigravity/antigravity-usage-failure'
import {
  readCachedClaudeLiveUsage,
  writeCachedClaudeLiveUsage
} from './providers/claude/claude-live-usage-cache'

const grokFetchMock = vi.fn()

vi.mock('../network/http-client', () => ({
  getMainHttpClient: () => ({
    fetch: grokFetchMock
  })
}))

const tempDirs: string[] = []

afterEach(() => {
  grokFetchMock.mockReset()
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    rmSync(dir, { recursive: true, force: true })
  }
})

describe('All-agents quota & rate-limit support (main & shared)', () => {
  it('enables /usage session account usage for all native-local agents, not only Codex', () => {
    const localLocation = {
      executionHostId: LOCAL_EXECUTION_HOST_ID as 'local',
      wslDistro: null,
      workspaceId: 'ws-1',
      workspaceKind: 'folder' as const
    }
    for (const provider of [
      'codex',
      'claude',
      'antigravity',
      'grok',
      'dsh',
      'opencode',
      'minimax',
      'zcode',
      'cursor',
      'kimi'
    ]) {
      expect(supportsSessionAccountUsage({ provider, location: localLocation })).toBe(true)
    }
    expect(
      supportsSessionAccountUsage({
        provider: 'codex',
        location: {
          executionHostId: toSshExecutionHostId('remote-host'),
          wslDistro: null,
          workspaceId: 'ws-1',
          workspaceKind: 'folder' as const
        }
      })
    ).toBe(false)
  })

  it('resolves rate limits and quota-reserve windows across Codex, Claude, Antigravity, and Grok', () => {
    const now = 1_760_000_000_000
    const antigravityLimits: ProviderRateLimits = {
      provider: 'antigravity',
      session: null,
      weekly: null,
      buckets: [
        {
          name: 'Gemini Models · 5h',
          usedPercent: 99.5,
          windowMinutes: 300,
          resetsAt: now + 3_600_000,
          resetDescription: null
        }
      ],
      updatedAt: now,
      error: null,
      status: 'ok'
    }
    const grokLimits: ProviderRateLimits = {
      provider: 'grok',
      session: null,
      weekly: null,
      monthly: {
        usedPercent: 100,
        windowMinutes: 43_200,
        resetsAt: now + 86_400_000,
        resetDescription: null
      },
      updatedAt: now,
      error: null,
      status: 'ok'
    }
    const state = createEmptyRateLimitState({
      antigravity: antigravityLimits,
      grok: grokLimits
    })

    expect(agentToRateLimitProvider('opencode')).toBe('opencode-go')
    expect(readAgentRateLimits(state, 'antigravity')).toBe(antigravityLimits)
    expect(readAgentRateLimits(state, 'grok')).toBe(grokLimits)
    expect(findQuotaReserveWindow(antigravityLimits, now)?.resetsAt).toBe(now + 3_600_000)
    expect(findQuotaReserveWindow(grokLimits, now)?.resetsAt).toBe(now + 86_400_000)
  })

  it('persists and restores Claude passive live usage cache without expired windows', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tavro-claude-cache-'))
    tempDirs.push(dir)
    const cacheFile = join(dir, 'claude-live-usage-cache.json')
    const now = 1_760_000_000_000

    writeCachedClaudeLiveUsage(
      '/Users/demo/.claude',
      {
        provider: 'claude',
        session: {
          usedPercent: 42,
          windowMinutes: 300,
          resetsAt: now + 7_200_000,
          resetDescription: null
        },
        weekly: {
          usedPercent: 18,
          windowMinutes: 10_080,
          resetsAt: now - 1_000,
          resetDescription: null
        },
        updatedAt: now,
        error: null,
        status: 'ok',
        usageMetadata: { source: 'live-session', authProvenance: 'system' }
      },
      cacheFile
    )

    const restored = readCachedClaudeLiveUsage('/Users/demo/.claude', now, cacheFile)
    expect(restored?.status).toBe('ok')
    expect(restored?.session?.usedPercent).toBe(42)
    expect(restored?.weekly).toBeNull()
    expect(restored?.usageMetadata?.source).toBe('live-session')
  })

  it('parses Antigravity Resets in countdown into a depleted 100% window with resetsAt', () => {
    expect(parseAntigravityResetCountdownMs('Quota exhausted. Resets in 2h 15m.')).toBe(
      (2 * 60 + 15) * 60 * 1000
    )
    expect(parseAntigravityResetCountdownMs('Rate limited, resets in 45m')).toBe(45 * 60 * 1000)

    const parsed = parseAntigravityUsageError(
      JSON.stringify({
        status: 'ERROR',
        error: { code: 'RESOURCE_EXHAUSTED', message: 'Quota exhausted. Resets in 1h 30m.' }
      })
    )
    expect(parsed?.kind).toBe('rate-limited')
    const now = 1_760_000_000_000
    const reading = antigravityFailureReading(parsed!, 'usage', now)
    expect(reading.status).toBe('ok')
    expect(reading.session?.usedPercent).toBe(100)
    expect(reading.session?.resetsAt).toBe(now + 90 * 60 * 1000)
    expect(reading.usageMetadata?.retryAtMs).toBe(now + 90 * 60 * 1000)
  })

  it('handles Grok HTTP 402 balance exhausted and HTTP 429 retry-after', async () => {
    const { fetchGrokRateLimits } = await import('./providers/grok/grok-fetcher')
    const authReadResult = {
      status: 'ok' as const,
      session: {
        accessToken: 'grok-token',
        expiresAtMs: Date.now() + 3_600_000,
        email: 'user@example.com',
        userId: 'u-1',
        teamId: null,
        oidcClientId: null
      }
    }

    grokFetchMock.mockResolvedValueOnce({
      status: 402,
      ok: false,
      headers: new Headers()
    })
    const depleted = await fetchGrokRateLimits({ authReadResult })
    expect(depleted.status).toBe('ok')
    expect(depleted.weekly?.usedPercent).toBe(100)
    expect(depleted.extraUsage?.unit).toBe('currency')
    if (depleted.extraUsage?.unit === 'currency') {
      expect(depleted.extraUsage.balance).toBe(0)
    }

    grokFetchMock.mockResolvedValueOnce({
      status: 429,
      ok: false,
      headers: new Headers({ 'retry-after': '120' })
    })
    const limited = await fetchGrokRateLimits({ authReadResult })
    expect(limited.status).toBe('error')
    expect(limited.usageMetadata?.failureKind).toBe('rate-limited')
    expect(limited.usageMetadata?.retryAtMs).toBeGreaterThan(Date.now())
  })
})
