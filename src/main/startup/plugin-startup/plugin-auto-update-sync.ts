import { isPluginAutoUpdateOn } from '../../../shared/plugins/catalog/plugin-update-policy'
import type { PluginAutoUpdater } from '../../plugins/catalog/plugin-auto-updater'
import { deferUntilRendererHydrated, type DeferredStartupTask } from '../deferred-startup-task'

export function createPluginAutoUpdateSync(args: {
  scheduled: boolean
  pluginSystemEnabled: () => boolean
  getSettings: () => Parameters<typeof isPluginAutoUpdateOn>[0]
  pluginAutoUpdater: Pick<PluginAutoUpdater, 'syncPeriodicRun' | 'run'>
}): (runNow: boolean) => void {
  return (runNow: boolean) => {
    if (!args.scheduled) {
      return
    }
    const enabled = args.pluginSystemEnabled() && isPluginAutoUpdateOn(args.getSettings())
    args.pluginAutoUpdater.syncPeriodicRun(enabled)
    if (enabled && runNow) {
      void args.pluginAutoUpdater
        .run()
        .catch((error) => console.warn('[plugins] auto-update failed:', error))
    }
  }
}

export function schedulePluginAutoUpdate(args: {
  isDisposed: () => boolean
  run: () => void
  fallbackMs: number
}): DeferredStartupTask {
  return deferUntilRendererHydrated(
    'plugin-auto-update',
    () => {
      if (!args.isDisposed()) {
        args.run()
      }
    },
    { fallbackMs: args.fallbackMs }
  )
}
