import { afterEach, expect, it, vi } from 'vitest'
import type { ProviderRateLimits } from '../../../shared/agent-usage/rate-limits/rate-limit-types'
import { fetchGrokRateLimits } from '../providers/grok/grok-fetcher'
import { RateLimitService } from './rate-limit-service'

const { unavailable } = vi.hoisted(() => ({
  unavailable:
    (provider: ProviderRateLimits['provider']) => async (): Promise<ProviderRateLimits> => ({
      provider,
      session: null,
      weekly: null,
      updatedAt: Date.now(),
      error: null,
      status: 'unavailable'
    })
}))

vi.mock('../providers/claude/claude-active-usage-fetch', () => ({
  fetchActiveClaudeRateLimits: unavailable('claude')
}))
vi.mock('../providers/codex/codex-fetcher', () => ({
  fetchCodexRateLimits: unavailable('codex')
}))
vi.mock('../providers/opencode-go/opencode-go-usage-source-selection', () => ({
  fetchOpenCodeGoUsage: unavailable('opencode-go')
}))
vi.mock('../providers/kimi/kimi-fetcher', () => ({ fetchKimiRateLimits: vi.fn() }))
vi.mock('../providers/minimax/minimax-fetcher', () => ({
  fetchMiniMaxRateLimits: unavailable('minimax')
}))
vi.mock('../providers/grok/grok-fetcher', () => ({ fetchGrokRateLimits: vi.fn() }))
vi.mock('../providers/grok/grok-auth', () => ({
  readGrokAuthSession: async () => ({
    status: 'ok',
    session: {
      accessToken: 'token',
      userId: 'user',
      email: 'one@example.com',
      teamId: null,
      expiresAtMs: null,
      oidcClientId: null
    }
  })
}))
vi.mock('../providers/cursor/cursor-fetcher', () => ({
  fetchCursorRateLimits: unavailable('cursor')
}))
vi.mock('../providers/cursor/cursor-auth', () => ({
  readCursorAuthSession: async () => ({ status: 'missing' })
}))
vi.mock('../providers/zcode/zcode-usage-fetcher', () => ({
  fetchZcodeRateLimits: unavailable('zcode')
}))
vi.mock('../providers/muse/muse-usage-fetcher', () => ({
  fetchMuseRateLimits: unavailable('muse')
}))
vi.mock('../providers/antigravity/antigravity-usage-fetcher', () => ({
  fetchAntigravityRateLimits: vi.fn()
}))
vi.mock('../../minimax/minimax-cookie-store', () => ({
  hasMiniMaxSessionCookie: async () => false
}))
vi.mock('../../minimax/minimax-api-key-store', () => ({ hasMiniMaxApiKey: async () => false }))
vi.mock('../../zcode/zcode-plan-api-key-store', () => ({ hasZcodePlanApiKey: async () => false }))

function reading(usedPercent: number, email: string): ProviderRateLimits {
  return {
    provider: 'grok',
    session: null,
    weekly: { usedPercent, resetsAt: null, windowMinutes: 10080, resetDescription: null },
    updatedAt: Date.now(),
    error: null,
    status: 'ok',
    usageMetadata: { source: 'oauth', authProvenance: email }
  }
}

afterEach(() => {
  vi.clearAllMocks()
})

it('does not publish the previous Grok account quota onto the account just selected', async () => {
  let home = '/home-a'
  const pending: ((value: ProviderRateLimits) => void)[] = []
  vi.mocked(fetchGrokRateLimits).mockImplementation(
    () =>
      new Promise((resolve) => {
        pending.push(resolve)
      })
  )
  const service = new RateLimitService()
  service.setGrokHomeResolver(
    async () => home,
    () => home
  )

  const first = service.refreshGrok()
  await vi.waitFor(() => expect(pending).toHaveLength(1))
  home = '/home-b'
  const second = service.refreshGrok()
  pending[0]?.(reading(80, 'a@example.com'))
  await vi.waitFor(() => expect(pending).toHaveLength(2))
  pending[1]?.(reading(11, 'b@example.com'))

  const state = await second
  await first
  expect(state.grok?.weekly?.usedPercent).toBe(11)
  expect(state.grok?.usageMetadata?.authProvenance).toBe('b@example.com')
  expect(state.grok?.weekly?.usedPercent).not.toBe(80)
})
