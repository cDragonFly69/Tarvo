import {
  cancelDeferredStartupTask,
  createDeferredStartupTask,
  registerDeferredStartupTask,
  type DeferredStartupTask
} from '../deferred-startup-task'
import type { PluginMarketplaceService } from '../../plugins/catalog/plugin-marketplace-service'
import { isPluginMarketplaceAbortError } from '../../plugins/catalog/plugin-marketplace-fetch-scheduler'

export const PLUGIN_MARKETPLACE_SEED_TASK_NAME = 'plugin-marketplace-seed'
export const PLUGIN_AUTO_UPDATE_STARTUP_DELAY_MS = 60_000
// Why: the official catalog fetch must not compete with first paint; opening the marketplace seeds sooner.
export const PLUGIN_MARKETPLACE_SEED_STARTUP_DELAY_MS = 15_000

function warnUnlessMarketplaceAbort(message: string, error: unknown): void {
  if (isPluginMarketplaceAbortError(error)) {
    return
  }
  console.warn(message, error)
}

export function createPluginMarketplaceSeedRunner(args: {
  getService: () => PluginMarketplaceService | null
  isEnabled: () => boolean
}): () => void {
  return () => {
    if (!args.isEnabled()) {
      return
    }
    const service = args.getService()
    if (!service) {
      return
    }
    void (async () => {
      await Promise.allSettled([
        service
          .seedOfficialSource()
          .catch((error) =>
            warnUnlessMarketplaceAbort(
              '[plugins] failed to configure the official marketplace:',
              error
            )
          ),
        service
          .seedCommunitySource()
          .catch((error) =>
            warnUnlessMarketplaceAbort('[plugins] failed to add the community marketplace:', error)
          )
      ])
      if (!args.isEnabled()) {
        return
      }
      // Why: seed refreshes missing sources; this refreshes user sources or expired snapshots under TTL.
      await service
        .refreshAll({ force: false })
        .catch((error) =>
          warnUnlessMarketplaceAbort('[plugins] failed to refresh stale marketplaces:', error)
        )
    })()
  }
}

export type PluginMarketplaceStartupController = {
  /** Schedules the catalog seed after renderer hydration (or fallback). */
  defer(fallbackMs: number): void
  /** User-opened marketplace entry: seeds immediately and clears the pending deferred seed. */
  requestOnDemand(): void
  isDeferredPending(): boolean
  dispose(): void
}

export function createPluginDeferredStartupState(controller: PluginMarketplaceStartupController): {
  push: (task: DeferredStartupTask) => void
  isDisposed: () => boolean
  cleanup: () => void
} {
  let disposed = false
  const tasks: DeferredStartupTask[] = []
  return {
    push: (task) => {
      tasks.push(task)
    },
    isDisposed: () => disposed,
    cleanup: () => {
      disposed = true
      controller.dispose()
      for (const task of tasks.splice(0)) {
        task.cancel()
      }
    }
  }
}

/** Keeps non-first-screen plugin catalog Git work off the startup critical path without changing on-demand behavior. */
export function createPluginMarketplaceStartup(args: {
  getService: () => PluginMarketplaceService | null
  isEnabled: () => boolean
  isOnline: () => boolean
}): PluginMarketplaceStartupController {
  return createPluginMarketplaceStartupController({
    isEnabled: args.isEnabled,
    isOnline: args.isOnline,
    seed: createPluginMarketplaceSeedRunner(args)
  })
}

export function createPluginMarketplaceStartupController(args: {
  isEnabled: () => boolean
  isOnline: () => boolean
  seed: () => void
}): PluginMarketplaceStartupController {
  let task: DeferredStartupTask | undefined
  const seedNow = (): void => {
    task?.cancel()
    if (!args.isEnabled()) {
      return
    }
    args.seed()
  }
  return {
    defer(fallbackMs: number): void {
      if (!args.isEnabled()) {
        return
      }
      task?.cancel()
      task = registerDeferredStartupTask(
        createDeferredStartupTask({
          name: PLUGIN_MARKETPLACE_SEED_TASK_NAME,
          fallbackMs,
          run: () => {
            if (args.isOnline()) {
              args.seed()
            }
          }
        })
      )
      task.start()
    },
    requestOnDemand(): void {
      cancelDeferredStartupTask(PLUGIN_MARKETPLACE_SEED_TASK_NAME)
      seedNow()
    },
    isDeferredPending(): boolean {
      const current = task ?? undefined
      return current?.state() === 'pending'
    },
    dispose(): void {
      task?.cancel()
      task = undefined
    }
  }
}
