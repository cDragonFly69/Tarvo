import {
  resolveTavroManagedCodexHomePath,
  getSystemCodexHomePath
} from '../../../codex/configuration/homes/codex-home-paths'
import { syncSystemConfigIntoLegacySharedCodexHomeOffMain } from '../../../codex/configuration/settings/codex-config-mirror-off-main'

type LegacySharedCodexConfigPaths = {
  sharedRuntimeHome: string
  systemCodexHome: string
}

export async function syncLegacySharedCodexConfigForRetainedPanes(
  paths?: LegacySharedCodexConfigPaths
): Promise<void> {
  try {
    const resolvedPaths = paths ?? {
      sharedRuntimeHome: resolveTavroManagedCodexHomePath(),
      systemCodexHome: getSystemCodexHomePath()
    }
    await syncSystemConfigIntoLegacySharedCodexHomeOffMain({
      runtimeHomePath: resolvedPaths.sharedRuntimeHome,
      systemHomePath: resolvedPaths.systemCodexHome
    })
  } catch (error) {
    // Retained-pane compatibility failures must not block real-home launches.
    console.warn('[codex-runtime-home] Failed to refresh legacy shared config:', error)
  }
}
