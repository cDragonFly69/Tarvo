import { createPluginMarketplaceAbortError } from './plugin-marketplace-fetch-scheduler'
import type { PluginMarketplaceSourceState } from './plugin-marketplace-projection'

type RefreshJob = {
  promise: Promise<PluginMarketplaceSourceState>
  force: boolean
}

/** Single-flight source jobs: duplicate work shares a promise, but force waits out non-forced runs. */
export class PluginMarketplaceRefreshJobs {
  private readonly jobs = new Map<string, RefreshJob>()

  constructor(private readonly isDisposed: () => boolean) {}

  enqueue(
    sourceId: string,
    force: boolean,
    perform: () => Promise<PluginMarketplaceSourceState>
  ): Promise<PluginMarketplaceSourceState> {
    if (this.isDisposed()) {
      return Promise.reject(createPluginMarketplaceAbortError())
    }
    const inFlight = this.jobs.get(sourceId)
    if (inFlight) {
      if (!force || inFlight.force) {
        return inFlight.promise
      }
      // Why: a non-forced in-flight job may serve fresh cache; a user-forced refresh must refetch after it.
      return this.track(sourceId, this.performAfter(inFlight.promise, perform), true)
    }
    return this.track(sourceId, perform(), force)
  }

  private async performAfter(
    previous: Promise<PluginMarketplaceSourceState>,
    perform: () => Promise<PluginMarketplaceSourceState>
  ): Promise<PluginMarketplaceSourceState> {
    await previous.then(
      () => undefined,
      () => undefined
    )
    if (this.isDisposed()) {
      throw createPluginMarketplaceAbortError()
    }
    return perform()
  }

  private track(
    sourceId: string,
    job: Promise<PluginMarketplaceSourceState>,
    force: boolean
  ): Promise<PluginMarketplaceSourceState> {
    this.jobs.set(sourceId, { promise: job, force })
    const release = (): void => {
      if (this.jobs.get(sourceId)?.promise === job) {
        this.jobs.delete(sourceId)
      }
    }
    void job.then(release, release)
    return job
  }
}
