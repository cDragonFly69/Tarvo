import { isPluginAutoUpdateOn } from '../../../shared/plugins/catalog/plugin-update-policy'
import type { PluginAutoUpdater } from '../../plugins/catalog/plugin-auto-updater'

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
