import {
  isMarketplaceListingSupported,
  type PluginMarketplaceEntry,
  type PluginMarketplaceGitSource
} from '../../../shared/plugins/catalog/plugin-marketplace'
import type { PluginMarketplaceFetchResult } from './plugin-marketplace-fetch'
import {
  PluginMarketplaceStore,
  type PluginMarketplaceCachedSnapshot,
  type PluginMarketplaceRegisteredSource
} from './plugin-marketplace-store'
import type {
  PluginBlockNotice,
  PluginKillListEntry
} from '../../../shared/plugins/catalog/plugin-kill-list'
import type { PluginImageCache } from '../media/plugin-image-cache'
import { PluginMarketplaceTeamPolicy } from './plugin-marketplace-team-policy'
import { pluginMarketplaceErrorMessage } from './plugin-marketplace-error-message'
import { sharedSourceRefresh } from './plugin-marketplace-shared-refresh'
import { PluginMarketplaceSourceSync } from './plugin-marketplace-source-sync'
import {
  pluginMarketplaceListing,
  pluginMarketplaceSourceState,
  type PluginMarketplaceListing,
  type PluginMarketplaceSourceState
} from './plugin-marketplace-projection'
import type { TavroCloudCapabilities } from '../../../shared/tavro-profiles/tavro-cloud-capabilities'
export type {
  PluginMarketplaceListing,
  PluginMarketplaceSourceState
} from './plugin-marketplace-projection'

export class PluginMarketplaceService {
  private readonly store: PluginMarketplaceStore
  private readonly teamPolicy: PluginMarketplaceTeamPolicy
  private readonly sourceSync: PluginMarketplaceSourceSync
  private readonly getKillListEntry: (
    pluginKey: string
  ) => (PluginKillListEntry & PluginBlockNotice) | null
  private readonly hostVersion: string | null

  constructor(options: {
    pluginsDataDir: string
    fetcher?: (
      source: PluginMarketplaceRegisteredSource,
      fetchOptions?: { signal?: AbortSignal }
    ) => Promise<PluginMarketplaceFetchResult>
    store?: PluginMarketplaceStore
    getKillListEntry?: (pluginKey: string) => (PluginKillListEntry & PluginBlockNotice) | null
    /** Picks which of an entry's releases to offer; without it the newest is offered. */
    hostVersion?: string
    imageCache?: PluginImageCache
    getTeamCapabilities?: () => TavroCloudCapabilities | undefined
    /** Bounds simultaneous plugin-source Git fetches; defaults to one. */
    maxConcurrentFetches?: number
    /** Automatic refreshes skip snapshots newer than this; defaults to six hours. */
    refreshTtlMs?: number
    now?: () => number
  }) {
    this.hostVersion = options.hostVersion ?? null
    this.store = options.store ?? new PluginMarketplaceStore(options.pluginsDataDir)
    this.teamPolicy = new PluginMarketplaceTeamPolicy(options.getTeamCapabilities)
    this.getKillListEntry = options.getKillListEntry ?? (() => null)
    this.sourceSync = new PluginMarketplaceSourceSync(
      this.store,
      this.teamPolicy,
      options.fetcher,
      options.imageCache ?? null,
      {
        maxConcurrentFetches: options.maxConcurrentFetches,
        refreshTtlMs: options.refreshTtlMs,
        now: options.now
      }
    )
  }

  /** Cancels queued fetches, aborts running Git children, and settles once they exit. */
  dispose(): Promise<void> {
    return this.sourceSync.dispose()
  }

  async listSources(): Promise<PluginMarketplaceSourceState[]> {
    await this.sourceSync.waitForOfficialSeed()
    const sources = await this.teamPolicy.list(this.store)
    return Promise.all(
      sources.map(async (source) => {
        let error = this.sourceSync.errorFor(source.id)
        const snapshot = await this.store.readSnapshot(source.id).catch((cause) => {
          error = pluginMarketplaceErrorMessage(cause)
          return null
        })
        return pluginMarketplaceSourceState(source, snapshot, error, this.teamPolicy)
      })
    )
  }

  addSource(source: PluginMarketplaceGitSource): Promise<PluginMarketplaceSourceState> {
    return this.sourceSync.addSource(source)
  }

  allowsSource(source: PluginMarketplaceGitSource): boolean {
    return this.teamPolicy.allows(source)
  }

  removeSource(sourceId: string): Promise<boolean> {
    return this.sourceSync.removeSource(sourceId)
  }

  seedOfficialSource(): Promise<PluginMarketplaceSourceState> {
    return this.sourceSync.seedOfficialSource()
  }

  /** Adds the community catalog once by default; see CommunityMarketplaceSeed. */
  seedCommunitySource(now?: number): Promise<void> {
    return this.sourceSync.seedCommunitySource(now)
  }

  refreshSource(sourceId: string): Promise<PluginMarketplaceSourceState> {
    return this.sourceSync.refreshSource(sourceId)
  }

  /** See sharedSourceRefresh: one update review's previews share one catalog fetch. */
  readonly refreshSourceShared = sharedSourceRefresh((sourceId) => this.refreshSource(sourceId))

  refreshAll(options: { force?: boolean } = {}): Promise<PluginMarketplaceSourceState[]> {
    return this.sourceSync.refreshAll(options)
  }

  async listPlugins(): Promise<PluginMarketplaceListing[]> {
    await this.sourceSync.waitForOfficialSeed()
    return (await this.listCachedPlugins()).sort((left, right) =>
      `${left.pluginKey}\0${left.marketplaceSourceId}`.localeCompare(
        `${right.pluginKey}\0${right.marketplaceSourceId}`
      )
    )
  }

  /** Listings from the cached catalogs in catalog order, without waiting on any fetch. */
  async listCachedPlugins(pluginKeys?: ReadonlySet<string>): Promise<PluginMarketplaceListing[]> {
    const states = await this.listSnapshots()
    return states.flatMap(({ source, snapshot }) =>
      snapshot.marketplace.plugins
        // Why: hide packs whose contribution kind this build no longer
        // supports (themes/icons/skills) so users never reach a dead install.
        .filter(
          (entry) =>
            (!pluginKeys || pluginKeys.has(entry.id)) &&
            isMarketplaceListingSupported(entry.categories)
        )
        .flatMap((entry) => this.listingFromEntry(source, snapshot, entry) ?? [])
    )
  }

  async findPlugin(
    marketplaceSourceId: string,
    pluginKey: string
  ): Promise<PluginMarketplaceListing | null> {
    const source = (await this.teamPolicy.list(this.store)).find(
      (candidate) => candidate.id === marketplaceSourceId
    )
    if (!source) {
      return null
    }
    const snapshot = await this.store.readSnapshot(source.id)
    // Preview/install key lookups must reject unsupported packs too.
    const entry = snapshot?.marketplace.plugins.find(
      (plugin) => plugin.id === pluginKey && isMarketplaceListingSupported(plugin.categories)
    )
    return snapshot && entry ? this.listingFromEntry(source, snapshot, entry) : null
  }

  private async listSnapshots(): Promise<
    { source: PluginMarketplaceRegisteredSource; snapshot: PluginMarketplaceCachedSnapshot }[]
  > {
    const sources = await this.teamPolicy.list(this.store)
    const snapshots = await Promise.all(
      sources.map(async (source) => ({
        source,
        snapshot: await this.store.readSnapshot(source.id)
      }))
    )
    return snapshots.filter(
      (
        candidate
      ): candidate is {
        source: PluginMarketplaceRegisteredSource
        snapshot: PluginMarketplaceCachedSnapshot
      } => candidate.snapshot !== null
    )
  }

  private listingFromEntry(
    source: PluginMarketplaceRegisteredSource,
    snapshot: PluginMarketplaceCachedSnapshot,
    entry: PluginMarketplaceEntry
  ): PluginMarketplaceListing | null {
    return pluginMarketplaceListing({
      source,
      snapshot,
      entry,
      hostVersion: this.hostVersion,
      blocked: this.getKillListEntry(entry.id),
      requiredRules: this.teamPolicy.requiredPluginRules(),
      managedByTeams: this.teamPolicy.managedByTeams(source.source)
    })
  }
}
