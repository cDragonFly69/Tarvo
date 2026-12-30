import { afterEach, expect, it, vi } from 'vitest'
import type {
  ProviderRateLimits,
  RateLimitState
} from '../../../shared/agent-usage/rate-limits/rate-limit-types'
import { createEmptyRateLimitState } from '../../../shared/agent-usage/rate-limits/rate-limit-state-factory'
import { fetchAntigravityRateLimits } from '../providers/antigravity/antigravity-usage-fetcher'
import type * as AntigravityUsageFetcher from '../providers/antigravity/antigravity-usage-fetcher'
import { AntigravityUsageCredentialStoreLockedError } from '../providers/antigravity/antigravity-usage-failure'
import { RateLimitService } from './rate-limit-service'

vi.mock('../providers/grok/grok-auth', () => ({
  readGrokAuthSession: async () => ({ status: 'missing' })
}))
vi.mock('../providers/antigravity/antigravity-usage-fetcher', async (importOriginal) => ({
  ...(await importOriginal<typeof AntigravityUsageFetcher>()),
  fetchAntigravityRateLimits: vi.fn()
}))

class UsageService extends RateLimitService {
  override async getState(): Promise<RateLimitState> {
    return createEmptyRateLimitState({
      ...this.state,
      antigravityAuthConfigured: this.antigravityAuthConfigured,
      inactiveAntigravityAccounts: this.buildInactiveAntigravityArray()
    })
  }

  seed(reading: ProviderRateLimits): void {
    this.updateState({ ...this.state, antigravity: reading })
  }

  poll(force = true): Promise<void> {
    return this.fetchAntigravityOnly({ force })
  }
}

const reading = (usedPercent: number): ProviderRateLimits => ({
  provider: 'antigravity',
  session: null,
  weekly: null,
  buckets: [
    {
      name: 'Gemini Models · 5h',
      usedPercent,
      windowMinutes: 300,
      resetsAt: null,
      resetDescription: null
    }
  ],
  updatedAt: 1_796_000_000_000,
  status: 'ok',
  error: null
})

afterEach(() => {
  vi.clearAllMocks()
  vi.restoreAllMocks()
})

it('clears old quota immediately on account change and discards the delayed outgoing response', async () => {
  const service = new UsageService()
  let accountId = 'outgoing'
  service.setAntigravityUsageLaunchResolver(async () => ({
    command: process.execPath,
    env: {},
    authConfigured: true,
    accountId
  }))
  const old = Promise.withResolvers<ProviderRateLimits>()
  const started = Promise.withResolvers<AbortSignal>()
  vi.mocked(fetchAntigravityRateLimits)
    .mockImplementationOnce(({ signal }) => {
      started.resolve(signal)
      return old.promise
    })
    .mockResolvedValueOnce(reading(20))
  service.seed(reading(40))
  const poll = service.poll()
  const oldSignal = await started.promise
  const snapshots: RateLimitState[] = []
  const detach = service.onStateChange((state) => snapshots.push(state))
  accountId = 'incoming'
  const changed = service.refreshForAntigravityAccountChange()
  try {
    expect((await service.getState()).antigravity?.buckets).toBeUndefined()
    expect(oldSignal.aborted).toBe(true)
    old.resolve(reading(90))
    await Promise.all([poll, changed])
    expect((await service.getState()).antigravity?.buckets?.[0]?.usedPercent).toBe(20)
    expect((await service.getState()).inactiveAntigravityAccounts).toEqual([])
    expect(snapshots.some((state) => state.antigravity?.buckets?.[0]?.usedPercent === 90)).toBe(
      false
    )
  } finally {
    old.resolve(reading(90))
    detach()
    service.stop()
  }
})

it('does not retain quota after failure when the CLI does not identify the reading account', async () => {
  const service = new UsageService()
  service.setAntigravityUsageLaunchResolver(async () => ({
    command: process.execPath,
    env: {},
    authConfigured: true
  }))
  service.seed(reading(60))
  vi.mocked(fetchAntigravityRateLimits).mockResolvedValue({
    provider: 'antigravity',
    session: null,
    weekly: null,
    status: 'error',
    error: 'request failed',
    updatedAt: 1_796_000_000_000
  })
  try {
    await service.poll()
    expect((await service.getState()).antigravity).toMatchObject({
      status: 'error',
      error: 'request failed'
    })
    expect((await service.getState()).antigravity?.buckets).toBeUndefined()
  } finally {
    service.stop()
  }
})

it('stops automated eligibility retries until user refresh or account change', async () => {
  const service = new UsageService()
  service.setAntigravityUsageLaunchResolver(async () => ({
    command: process.execPath,
    env: {},
    authConfigured: true
  }))
  service.seed({
    provider: 'antigravity',
    session: null,
    weekly: null,
    status: 'unavailable',
    error: 'Verify account',
    updatedAt: 1,
    usageMetadata: { failureKind: 'no-subscription' }
  })
  vi.mocked(fetchAntigravityRateLimits).mockResolvedValue(reading(20))
  try {
    await service.poll(false)
    expect((await service.getState()).antigravity?.usageMetadata?.failureKind).toBe(
      'no-subscription'
    )
    await service.poll(true)
    expect((await service.getState()).antigravity?.buckets?.[0]?.usedPercent).toBe(20)
  } finally {
    service.stop()
  }
})

it('reports a locked credential store without mislabeling it as a missing CLI', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  const service = new UsageService()
  service.setAntigravityUsageLaunchResolver(async () => {
    throw new AntigravityUsageCredentialStoreLockedError()
  })
  try {
    await service.poll()
    expect((await service.getState()).antigravity).toMatchObject({
      status: 'error',
      usageMetadata: { failureKind: 'keychain-unavailable' }
    })
  } finally {
    service.stop()
  }
})

it('refreshes each inactive account independently, exposes loading and failure, and bypasses debounce only when forced', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  const service = new UsageService()
  const deferred = Promise.withResolvers<ProviderRateLimits>()
  const started = Promise.withResolvers<void>()
  const otherStarted = Promise.withResolvers<void>()
  let value = 75
  service.setAntigravityUsageLaunchResolver(async () => ({
    command: process.execPath,
    env: {},
    authConfigured: true,
    accountId: 'active'
  }))
  vi.mocked(fetchAntigravityRateLimits).mockResolvedValue(reading(20))
  service.setAntigravityUsageAccountsResolver(async () => ({
    activeAccountId: 'active',
    accounts: [
      {
        id: 'active',
        readUsage: async () => {
          throw new Error('Active account must use its own cycle')
        }
      },
      {
        id: 'saved',
        readUsage: async () => {
          started.resolve()
          return deferred.promise
        }
      },
      {
        id: 'failed',
        readUsage: async () => {
          throw new Error('Token store unavailable')
        }
      },
      {
        id: 'other',
        readUsage: async () => {
          otherStarted.resolve()
          return reading(value)
        }
      }
    ]
  }))
  try {
    const polling = service.poll()
    await started.promise
    await otherStarted.promise
    expect((await service.getState()).inactiveAntigravityAccounts).toContainEqual({
      accountId: 'saved',
      rateLimits: null,
      updatedAt: 0,
      isFetching: true
    })
    deferred.resolve(reading(45))
    await polling
    const state = await service.getState()
    expect(state.antigravity?.buckets?.[0]?.usedPercent).toBe(20)
    expect(state.inactiveAntigravityAccounts).toMatchObject([
      {
        accountId: 'saved',
        isFetching: false,
        rateLimits: {
          status: 'ok',
          buckets: [{ usedPercent: 45 }],
          usageMetadata: { authProvenance: 'antigravity:saved' }
        }
      },
      {
        accountId: 'failed',
        isFetching: false,
        rateLimits: { status: 'error', usageMetadata: { failureKind: 'unknown' } }
      },
      {
        accountId: 'other',
        isFetching: false,
        rateLimits: { status: 'ok', buckets: [{ usedPercent: 75 }] }
      }
    ])
    value = 80
    await service.poll(false)
    expect(
      (await service.getState()).inactiveAntigravityAccounts?.find(
        (entry) => entry.accountId === 'other'
      )?.rateLimits?.buckets?.[0]?.usedPercent
    ).toBe(75)
    await service.poll(true)
    expect(
      (await service.getState()).inactiveAntigravityAccounts?.find(
        (entry) => entry.accountId === 'other'
      )?.rateLimits?.buckets?.[0]?.usedPercent
    ).toBe(80)
  } finally {
    deferred.resolve(reading(45))
    service.stop()
  }
})

it('discards a delayed inactive result after that account becomes active', async () => {
  const service = new UsageService()
  let active = 'a'
  const deferred = Promise.withResolvers<ProviderRateLimits>()
  const started = Promise.withResolvers<AbortSignal>()
  service.setAntigravityUsageLaunchResolver(async () => ({
    command: process.execPath,
    env: {},
    authConfigured: true,
    accountId: active
  }))
  vi.mocked(fetchAntigravityRateLimits).mockResolvedValue(reading(10))
  service.setAntigravityUsageAccountsResolver(async () => ({
    activeAccountId: active,
    accounts: [
      { id: 'a', readUsage: async () => reading(20) },
      {
        id: 'b',
        readUsage: async (signal) => {
          started.resolve(signal)
          return deferred.promise
        }
      }
    ]
  }))
  try {
    const polling = service.poll()
    const oldSignal = await started.promise
    active = 'b'
    const switched = service.refreshForAntigravityAccountChange()
    expect(oldSignal.aborted).toBe(true)
    deferred.resolve(reading(99))
    await Promise.all([polling, switched])
    const state = await service.getState()
    expect(state.antigravity?.buckets?.[0]?.usedPercent).toBe(10)
    expect(state.inactiveAntigravityAccounts).toMatchObject([
      { accountId: 'a', isFetching: false, rateLimits: { buckets: [{ usedPercent: 20 }] } }
    ])
    active = 'a'
    const refreshing = service.refreshForAntigravityAccountChange('a')
    expect((await service.getState()).antigravity).toMatchObject({
      status: 'fetching',
      buckets: [{ usedPercent: 20 }]
    })
    await refreshing
    expect((await service.getState()).inactiveAntigravityAccounts).toMatchObject([
      { accountId: 'b', rateLimits: { buckets: [{ usedPercent: 99 }] } }
    ])
  } finally {
    deferred.resolve(reading(99))
    service.stop()
  }
})
