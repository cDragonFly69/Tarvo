import {
  OFFICIAL_MARKETPLACE_GIT_SOURCE,
  isOfficialMarketplaceGitSource,
  pluginMarketplaceGitSourceSchema,
  type PluginMarketplaceGitSource
} from '../../../shared/plugins/catalog/plugin-marketplace'
import { COMMUNITY_MARKETPLACE_GIT_SOURCE } from '../../../shared/plugins/catalog/plugin-install-link'
import {
  fetchPluginMarketplace,
  type PluginMarketplaceFetchResult
} from './plugin-marketplace-fetch'
import {
  marketplaceSourceId,
  type PluginMarketplaceRegisteredSource,
  type PluginMarketplaceStore
} from './plugin-marketplace-store'
import type { PluginImageCache } from '../media/plugin-image-cache'
import { cacheValidatedMarketplace } from './plugin-marketplace-provenance'
import { CommunityMarketplaceSeed } from './plugin-community-marketplace-seed'
import type { PluginMarketplaceTeamPolicy } from './plugin-marketplace-team-policy'
import { pluginMarketplaceErrorMessage } from './plugin-marketplace-error-message'
import { pluginMarketplaceSourceState } from './plugin-marketplace-projection'
import type { PluginMarketplaceSourceState } from './plugin-marketplace-projection'
import {
  createPluginMarketplaceAbortError,
  isPluginMarketplaceAbortError,
  PluginMarketplaceFetchScheduler
} from './plugin-marketplace-fetch-scheduler'
import {
  isAutomaticMarketplaceRefreshDue,
  PLUGIN_MARKETPLACE_REFRESH_TTL_MS
} from './plugin-marketplace-refresh-policy'

type MarketplaceFetcher = (
  source: PluginMarketplaceRegisteredSource,
  options?: { signal?: AbortSignal }
) => Promise<PluginMarketplaceFetchResult>

/** Owns catalog sync: seeding, TTL-aware refreshes, single-flight jobs and bounded Git fetches. */
export class PluginMarketplaceSourceSync {
  private readonly refreshJobs = new Map<string, Promise<PluginMarketplaceSourceState>>()
  private readonly lastAttemptAt = new Map<string, number>()
  private readonly fetchScheduler: PluginMarketplaceFetchScheduler
  private readonly refreshTtlMs: number
  private readonly now: () => number
  private readonly sourceErrors = new Map<string, string>()
  private officialSeedPromise: Promise<PluginMarketplaceSourceState> | null = null
  private officialSeedRequested = false
  private disposed = false
  private disposePromise: Promise<void> | null = null
  private readonly communitySeed: CommunityMarketplaceSeed

  constructor(
    private readonly store: PluginMarketplaceStore,
    private readonly teamPolicy: PluginMarketplaceTeamPolicy,
    private readonly fetcher: MarketplaceFetcher = fetchPluginMarketplace,
    private readonly imageCache: PluginImageCache | null = null,
    options: {
      maxConcurrentFetches?: number
      refreshTtlMs?: number
      now?: () => number
    } = {}
  ) {
    this.refreshTtlMs = options.refreshTtlMs ?? PLUGIN_MARKETPLACE_REFRESH_TTL_MS
    this.now = options.now ?? (() => Date.now())
    this.fetchScheduler = new PluginMarketplaceFetchScheduler(options.maxConcurrentFetches)
    this.communitySeed = new CommunityMarketplaceSeed(this.store, (source) =>
      this.addSource(source)
    )
  }

  /** Cancels queued fetches, aborts running Git children, and settles once they exit. */
  dispose(): Promise<void> {
    if (!this.disposed) {
      this.disposed = true
      this.disposePromise = this.fetchScheduler.dispose()
    }
    return this.disposePromise ?? Promise.resolve()
  }

  errorFor(sourceId: string): string | undefined {
    return this.sourceErrors.get(sourceId)
  }

  async addSource(source: PluginMarketplaceGitSource): Promise<PluginMarketplaceSourceState> {
    const parsedSource = pluginMarketplaceGitSourceSchema.parse(source)
    if (!this.teamPolicy.allows(parsedSource)) {
      throw new Error('This plugin catalog is turned off by your team.')
    }
    if (this.disposed) {
      throw createPluginMarketplaceAbortError()
    }
    const sourceId = marketplaceSourceId(parsedSource)
    const inFlight = this.refreshJobs.get(sourceId)
    if (inFlight) {
      return inFlight
    }
    return this.trackRefreshJob(sourceId, this.performAddSource(parsedSource, sourceId))
  }

  async removeSource(sourceId: string): Promise<boolean> {
    if (this.teamPolicy.isManaged(sourceId)) {
      throw new Error('This plugin catalog is managed by your team.')
    }
    const source = (await this.store.listSources()).find((candidate) => candidate.id === sourceId)
    if (source && isOfficialMarketplaceGitSource(source.source.url)) {
      throw new Error('the official marketplace is managed by Tavro and cannot be removed')
    }
    const removed = await this.store.removeSource(sourceId)
    if (removed) {
      this.sourceErrors.delete(sourceId)
      if (this.officialSeedRequested) {
        // Recover the managed source when a full profile frees a slot, without restart.
        await this.seedOfficialSource().catch(() => undefined)
      }
    }
    return removed
  }

  seedOfficialSource(): Promise<PluginMarketplaceSourceState> {
    if (!this.teamPolicy.allows(OFFICIAL_MARKETPLACE_GIT_SOURCE)) {
      return Promise.reject(new Error('The official plugin catalog is turned off by your team.'))
    }
    this.officialSeedRequested = true
    if (!this.officialSeedPromise) {
      const seed = this.performOfficialSeed()
      this.officialSeedPromise = seed
      void seed.catch(() => {
        if (this.officialSeedPromise === seed) {
          // Store/full-list failures must permit later seeding attempts.
          this.officialSeedPromise = null
        }
      })
    }
    return this.officialSeedPromise
  }

  /** Adds the community catalog once by default; see CommunityMarketplaceSeed. */
  seedCommunitySource(now?: number): Promise<void> {
    return this.teamPolicy.allows(COMMUNITY_MARKETPLACE_GIT_SOURCE)
      ? this.communitySeed.run(now)
      : Promise.resolve()
  }

  refreshSource(sourceId: string): Promise<PluginMarketplaceSourceState> {
    return this.enqueueRefresh(sourceId, true)
  }

  async refreshAll(options: { force?: boolean } = {}): Promise<PluginMarketplaceSourceState[]> {
    await this.waitForOfficialSeed()
    const sources = await this.teamPolicy.list(this.store)
    const force = options.force !== false
    return Promise.all(sources.map((source) => this.enqueueRefresh(source.id, force)))
  }

  async waitForOfficialSeed(): Promise<void> {
    await this.officialSeedPromise?.catch(() => undefined)
    await this.communitySeed.settled()
  }

  /** Concurrent refreshes of one source share a job; `force` bypasses the TTL cache. */
  private enqueueRefresh(sourceId: string, force: boolean): Promise<PluginMarketplaceSourceState> {
    if (this.disposed) {
      return Promise.reject(createPluginMarketplaceAbortError())
    }
    const inFlight = this.refreshJobs.get(sourceId)
    if (inFlight) {
      return inFlight
    }
    return this.trackRefreshJob(sourceId, this.performRefresh(sourceId, force))
  }

  private trackRefreshJob(
    sourceId: string,
    job: Promise<PluginMarketplaceSourceState>
  ): Promise<PluginMarketplaceSourceState> {
    this.refreshJobs.set(sourceId, job)
    const release = (): void => {
      if (this.refreshJobs.get(sourceId) === job) {
        this.refreshJobs.delete(sourceId)
      }
    }
    void job.then(release, release)
    return job
  }

  private async performAddSource(
    parsedSource: PluginMarketplaceGitSource,
    sourceId: string
  ): Promise<PluginMarketplaceSourceState> {
    const existing = (await this.store.listSources()).find((candidate) => candidate.id === sourceId)
    const candidate: PluginMarketplaceRegisteredSource = existing ?? {
      id: sourceId,
      source: parsedSource,
      addedAt: Date.now()
    }
    const fetched = await this.scheduleFetch(candidate)
    if (!this.teamPolicy.allows(parsedSource)) {
      throw new Error('This plugin catalog is turned off by your team.')
    }
    const registered = existing ?? (await this.store.addSource(parsedSource, candidate.addedAt))
    try {
      const snapshot = await this.store.writeSnapshot({
        source: registered,
        ...fetched,
        fetchedAt: this.now()
      })
      this.sourceErrors.delete(registered.id)
      return pluginMarketplaceSourceState(registered, snapshot, undefined, this.teamPolicy)
    } catch (error) {
      if (!existing) {
        await this.store.removeSource(registered.id).catch(() => undefined)
      }
      throw error
    }
  }

  private async performRefresh(
    sourceId: string,
    force: boolean
  ): Promise<PluginMarketplaceSourceState> {
    const source = (await this.teamPolicy.list(this.store)).find(
      (candidate) => candidate.id === sourceId
    )
    if (!source) {
      throw new Error(`unknown marketplace source: ${sourceId}`)
    }
    if (!force) {
      const snapshot = await this.store.readSnapshot(source.id).catch(() => null)
      if (
        !isAutomaticMarketplaceRefreshDue({
          snapshot,
          lastAttemptAt: this.lastAttemptAt.get(source.id),
          now: this.now(),
          ttlMs: this.refreshTtlMs
        })
      ) {
        return pluginMarketplaceSourceState(
          source,
          snapshot,
          this.sourceErrors.get(source.id),
          this.teamPolicy
        )
      }
    }
    try {
      const fetched = await this.scheduleFetch(source)
      const snapshot = await this.store.writeSnapshot({
        source,
        ...fetched,
        fetchedAt: this.now()
      })
      this.sourceErrors.delete(source.id)
      return pluginMarketplaceSourceState(source, snapshot, undefined, this.teamPolicy)
    } catch (error) {
      if (this.disposed || isPluginMarketplaceAbortError(error)) {
        throw error
      }
      const cached = await this.store.readSnapshot(source.id).catch(() => null)
      const message = pluginMarketplaceErrorMessage(error)
      this.sourceErrors.set(source.id, message)
      if (!cached) {
        throw error
      }
      return pluginMarketplaceSourceState(source, cached, message, this.teamPolicy)
    }
  }

  private async performOfficialSeed(): Promise<PluginMarketplaceSourceState> {
    const sources = await this.store.listSources()
    const existing = sources.find(({ source }) => this.teamPolicy.isDefaultOfficialSource(source))
    const source =
      existing ?? (await this.store.addSource(OFFICIAL_MARKETPLACE_GIT_SOURCE, Date.now()))
    try {
      return await this.enqueueRefresh(source.id, false)
    } catch (error) {
      if (isPluginMarketplaceAbortError(error)) {
        throw error
      }
      // Keep official source configuration offline so later refreshes need no user-supplied URL.
      const cached = await this.store.readSnapshot(source.id).catch(() => null)
      const message = pluginMarketplaceErrorMessage(error)
      this.sourceErrors.set(source.id, message)
      return pluginMarketplaceSourceState(source, cached, message, this.teamPolicy)
    }
  }

  private scheduleFetch(
    source: PluginMarketplaceRegisteredSource
  ): Promise<PluginMarketplaceFetchResult> {
    this.lastAttemptAt.set(source.id, this.now())
    return this.fetchScheduler.run((signal) => this.fetchAndValidate(source, signal))
  }

  private async fetchAndValidate(
    source: PluginMarketplaceRegisteredSource,
    signal: AbortSignal
  ): Promise<PluginMarketplaceFetchResult> {
    return cacheValidatedMarketplace(
      source,
      await this.fetcher(source, { signal }),
      this.imageCache
    )
  }
}
