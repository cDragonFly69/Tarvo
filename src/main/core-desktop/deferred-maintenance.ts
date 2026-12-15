import type { Store } from '../persistence/loading-store/store'
import type { TavroRuntimeService } from '../runtime/tavro-runtime'
import {
  collectWorktreeTrashSweepRoots,
  sweepStaleWorktreeTrash
} from '../workspaces/removal/worktree-trash'
import { worktreeRemovalLifetime } from '../workspaces/removal/worktree-removal-lifetime'
import { refreshInstalledOpenCodeStatusPlugins } from '../opencode/status-hooks/opencode-status-plugin-startup-refresh'
import { pruneDesktopTavrodArtifactCache } from '../tavrod/artifact-slots/tavrod-artifact-cache-retention'
import { runGatedWslMoveDesktopRewritePass } from '../persistence/moving-wsl-projects/desktop-state/wsl-move-desktop-rewrite'
import { reapLeftoverMacOSPermissionStatusHelpers } from '../computer/macos-permissions/macos-permission-status-leftover-reap'
import { WslUsageReporter } from '../telemetry/wsl-usage-reporter'
import { logStartupMilestone } from '../startup/diagnostics/startup-diagnostics'
import { deferUntilComposerTimeToType } from '../startup/deferred-startup-task'

export type DeferredMaintenanceArgs = {
  runtime: TavroRuntimeService
  store: Store
  userDataPath: string
  fallbackMs: number
  releaseProviderMaintenance: () => void
}

export function scheduleDeferredMaintenance(args: DeferredMaintenanceArgs): void {
  const { runtime, store, userDataPath } = args
  const afterInputReady = (taskName: string, task: () => void): void => {
    deferUntilComposerTimeToType(
      taskName,
      () => {
        const startedAt = performance.now()
        try {
          task()
        } finally {
          logStartupMilestone('composer-deferred-task-done', {
            task: taskName,
            durationMs: Number((performance.now() - startedAt).toFixed(2))
          })
        }
      },
      { fallbackMs: args.fallbackMs }
    )
  }
  // Finish recorded deletes and old trash left across crashes; defer disk sweeps so they do not compete with first paint/catalog hydration.
  afterInputReady('worktree-trash-sweep', () => {
    args.releaseProviderMaintenance()
    void sweepStaleWorktreeTrash(
      collectWorktreeTrashSweepRoots(store.getRepos(), store.getSettings())
    ).catch((error) => {
      console.warn('[worktrees] Failed to sweep leftover worktree directories:', error)
    })
    worktreeRemovalLifetime.resume(() => runtime.finishInterruptedWorktreeRemovals())
  })
  // Defer noncritical plugin-file refresh past first paint.
  afterInputReady('opencode-status-plugin-refresh', () => {
    refreshInstalledOpenCodeStatusPlugins(store.getSettings())
  })
  afterInputReady('wsl-usage-reporter', () => {
    new WslUsageReporter(store, userDataPath).start()
  })
  // Suspended permission probes left by older builds hold LaunchServices slots until every app launch hangs.
  afterInputReady('macos-permission-helper-reap', () => {
    void reapLeftoverMacOSPermissionStatusHelpers()
  })
  afterInputReady('tavrod-artifact-cache-prune', () => {
    void pruneDesktopTavrodArtifactCache(userDataPath).catch((error) => {
      console.warn('[tavrod-artifacts] Failed to bound the slot cache:', error)
    })
  })
  // The startup pass ran before browser sessions and any window existed, so `browser-cookies` paused.
  afterInputReady('wsl-move-desktop-rewrite', () => {
    void runGatedWslMoveDesktopRewritePass({ userDataPath })
  })
}
