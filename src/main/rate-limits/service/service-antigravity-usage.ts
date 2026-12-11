import { RateLimitServiceFullCyclePreparation } from './service-full-cycle-preparation'
import { disabledUsageSnapshot } from './disabled-usage-snapshot'
import { fetchAntigravityRateLimits } from '../providers/antigravity/antigravity-usage-fetcher'
import {
  antigravityFailureReading,
  describeAntigravityThrownError
} from '../providers/antigravity/antigravity-usage-failure'
import type { ProviderRateLimits } from '../../../shared/agent-usage/rate-limits/rate-limit-types'
import { INACTIVE_FETCH_DEBOUNCE_MS } from './service-types'
import { forEachWithConcurrency } from '../../../shared/concurrency/map-with-concurrency'

const INACTIVE_ANTIGRAVITY_CONCURRENCY = 2

export abstract class RateLimitServiceAntigravityUsage extends RateLimitServiceFullCyclePreparation {
  private antigravityRosterOrder = new Map<string, number>()

  protected buildInactiveAntigravityArray() {
    const position = (id: string): number => this.antigravityRosterOrder.get(id) ?? Infinity
    return this.buildInactiveArray(
      this.antigravityAccountUsageCache,
      this.antigravityAccountsFetching
    )
      .filter(({ accountId }) => accountId !== this.activeAntigravityAccountId)
      .sort((left, right) => position(left.accountId) - position(right.accountId))
  }

  protected isAntigravityUsageEnabled(): boolean {
    return (
      this.antigravityUsageLaunchResolver !== null &&
      (this.antigravityUsageEnabledResolver?.() ?? true)
    )
  }

  protected async runFetchAntigravityOnlyCycle(
    cycleSignal: AbortSignal,
    options?: { force?: boolean }
  ): Promise<void> {
    const resolveLaunch = this.antigravityUsageLaunchResolver
    if (!this.isAntigravityUsageEnabled() || !resolveLaunch) {
      this.updateState({
        ...this.state,
        antigravity: disabledUsageSnapshot('antigravity')
      })
      return
    }
    const generation = this.antigravityFetchGeneration
    const signal = AbortSignal.any([cycleSignal, this.antigravityUsageAbortController.signal])
    const isCurrent = (): boolean =>
      !signal.aborted && generation === this.antigravityFetchGeneration
    await Promise.all([
      this.readActiveAntigravityUsage(signal, isCurrent, options),
      this.readInactiveAntigravityUsage(signal, generation, isCurrent, options)
    ])
  }

  private async readActiveAntigravityUsage(
    signal: AbortSignal,
    isCurrent: () => boolean,
    options?: { force?: boolean }
  ): Promise<void> {
    const resolveLaunch = this.antigravityUsageLaunchResolver!
    if (!options?.force && this.shouldSkipAutomatedFetch('antigravity', this.state.antigravity)) {
      return
    }
    const previous = this.state.antigravity
    let sameAccountPrevious: ProviderRateLimits | null = null
    let resolvedAccountId: string | null = null
    // Keep prior reading visible while resolving launch; account switches clear state explicitly.
    this.updateState({
      ...this.state,
      antigravity: this.withFetchingStatus(previous, 'antigravity')
    })
    let reading: ProviderRateLimits
    try {
      const launch = await resolveLaunch(signal)
      if (!isCurrent()) {
        return
      }
      this.antigravityAuthConfigured = launch.authConfigured
      resolvedAccountId = launch.accountId ?? null
      this.activeAntigravityAccountId = resolvedAccountId
      const provenance = resolvedAccountId ? `antigravity:${resolvedAccountId}` : undefined
      sameAccountPrevious =
        provenance && previous?.usageMetadata?.authProvenance === provenance
          ? previous
          : resolvedAccountId
            ? (this.antigravityAccountUsageCache.get(resolvedAccountId) ?? null)
            : null
      this.updateState({
        ...this.state,
        antigravity: this.withFetchingStatus(sameAccountPrevious, 'antigravity')
      })
      reading = await fetchAntigravityRateLimits({ launch, signal })
      reading = {
        ...reading,
        usageMetadata: { ...reading.usageMetadata, authProvenance: provenance }
      }
    } catch (error) {
      if (!isCurrent()) {
        return
      }
      reading = antigravityFailureReading(describeAntigravityThrownError(error), 'prepare')
    }
    if (!isCurrent()) {
      return
    }
    const applied = this.applyStalePolicy(reading, sameAccountPrevious)
    if (resolvedAccountId) {
      this.antigravityAccountUsageCache.set(resolvedAccountId, applied)
    }
    this.trackActiveFailureStreak('antigravity', reading)
    this.updateState({
      ...this.state,
      antigravity: applied
    })
  }

  private async readInactiveAntigravityUsage(
    signal: AbortSignal,
    generation: number,
    isCurrent: () => boolean,
    options?: { force?: boolean }
  ): Promise<void> {
    const resolveAccounts = this.antigravityUsageAccountsResolver
    if (
      !resolveAccounts ||
      (!options?.force &&
        Date.now() - this.lastInactiveAntigravityFetchAt < INACTIVE_FETCH_DEBOUNCE_MS)
    ) {
      return
    }
    const addedFetchingIds: string[] = []
    try {
      const roster = await resolveAccounts(signal)
      if (!isCurrent()) {
        return
      }
      this.antigravityRosterOrder = new Map(roster.accounts.map(({ id }, index) => [id, index]))
      const savedIds = new Set(roster.accounts.map(({ id }) => id))
      for (const id of this.antigravityAccountUsageCache.keys()) {
        if (!savedIds.has(id)) {
          this.antigravityAccountUsageCache.delete(id)
        }
      }
      const accounts = roster.accounts.filter(
        ({ id }) =>
          id !== roster.activeAccountId &&
          (options?.force ||
            !this.shouldSkipAutomatedFetch(
              'antigravity',
              this.antigravityAccountUsageCache.get(id) ?? null
            ))
      )
      if (accounts.length === 0) {
        return
      }
      for (const { id } of accounts) {
        this.antigravityAccountsFetching.add(id)
        addedFetchingIds.push(id)
      }
      this.pushToRenderer()
      await forEachWithConcurrency(accounts, INACTIVE_ANTIGRAVITY_CONCURRENCY, async (account) => {
        if (!isCurrent()) {
          return
        }
        let reading: ProviderRateLimits
        try {
          reading = await account.readUsage(signal)
        } catch (error) {
          if (!isCurrent()) {
            return
          }
          reading = antigravityFailureReading(describeAntigravityThrownError(error), 'prepare')
        }
        if (!isCurrent()) {
          return
        }
        const attributed = {
          ...reading,
          usageMetadata: {
            ...reading.usageMetadata,
            authProvenance: `antigravity:${account.id}`
          }
        }
        this.antigravityAccountUsageCache.set(
          account.id,
          this.applyStalePolicy(
            attributed,
            this.antigravityAccountUsageCache.get(account.id) ?? null
          )
        )
        this.antigravityAccountsFetching.delete(account.id)
        this.pushToRenderer()
      })
    } catch (error) {
      if (!isCurrent()) {
        return
      }
      const failure = antigravityFailureReading(describeAntigravityThrownError(error), 'prepare')
      for (const [id, previous] of this.antigravityAccountUsageCache) {
        if (id !== this.activeAntigravityAccountId) {
          this.antigravityAccountUsageCache.set(id, this.applyStalePolicy(failure, previous))
        }
      }
    } finally {
      if (generation === this.antigravityFetchGeneration) {
        for (const id of addedFetchingIds) {
          this.antigravityAccountsFetching.delete(id)
        }
        if (isCurrent()) {
          this.lastInactiveAntigravityFetchAt = Date.now()
        }
        this.pushToRenderer()
      }
    }
  }
}
