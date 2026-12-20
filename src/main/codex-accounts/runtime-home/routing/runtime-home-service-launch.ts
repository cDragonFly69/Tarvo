import { syncCodexResourcesOffMain } from '../../../codex/trust/project-trust/codex-project-trust-worker-client'
import { resolveHostCodexSessionSourceHome } from '../../../codex/history/rollouts/codex-session-source-home'
import { startSystemCodexSessionBridgeInBackground } from '../../../codex/history/bridges/codex-session-bridge'
import { isCodexHistorySharedAcrossAccounts } from './codex-history-sharing'
import {
  getTavroManagedCodexHomePath,
  getSystemCodexHomePath,
  resolveTavroManagedCodexHomePath
} from '../../../codex/configuration/homes/codex-home-paths'
import { syncSystemConfigIntoManagedCodexHomeOffMain } from '../../../codex/configuration/settings/codex-config-mirror-off-main'
import { normalizeRuntimePathForComparison } from '../../../../shared/file-access/cross-platform-path'
import { normalizeCodexRuntimeSelection } from '../../account-management/runtime-selection'
import type { CodexAccountSelectionTarget } from '../../../../shared/agent-accounts/codex/codex-selection-lane'
import { hasCustomCodexHomeOverrideForLaunch } from '../../../codex/configuration/homes/codex-real-home-path'
import {
  prepareTavroIsolatedCodexHomeForLaunch,
  resolveTavroIsolatedCodexHomePath
} from '../../../codex/configuration/homes/codex-isolated-home'
import {
  markCodexSessionBackfillMarkerNeedsFullScan,
  markCodexSessionBackfillMarkerPending
} from '../../../codex/history/backfill/codex-session-backfill-marker'
import { resolveCodexSessionBackfillPaths } from '../../../codex/history/backfill/codex-session-backfill'
import { ManagedCodexHomeTemporarilyUnavailableError } from '../../managed-homes/host-codex-managed-home-ownership'
import { CodexRuntimeHomeRouting } from './runtime-home-service-home-routing'
import { blockedWslDistroForExec } from '../../../wsl/discovery/wsl-background-exec-gate'
import { getWslHomeAsync } from '../../../wsl/discovery/distro-catalog'
import type { CodexHomeLaunchOptions } from '../runtime-home-service-types'

export abstract class CodexRuntimeHomeLaunch extends CodexRuntimeHomeRouting {
  protected initializeLastSyncedState(): void {
    const settings = this.store.getSettings()
    const activeAccount = this.getActiveAccount(
      settings.codexManagedAccounts,
      normalizeCodexRuntimeSelection(settings).host
    )
    // WSL selection must not make cold-start reconciliation treat host auth as previously managed.
    this.lastSyncedAccountId = this.getWslManagedHomePath(activeAccount)
      ? null
      : normalizeCodexRuntimeSelection(settings).host
  }

  /** Prepare the launch home without waiting for background history bridging. */
  async prepareForCodexLaunch(
    target?: CodexAccountSelectionTarget,
    launchEnv?: NodeJS.ProcessEnv,
    options?: CodexHomeLaunchOptions
  ): Promise<string | null> {
    if (target?.runtime === 'wsl') {
      return this.prepareForCodexLaunchAsync(target, launchEnv, options)
    }
    let expectedAccountId = normalizeCodexRuntimeSelection(this.store.getSettings()).host
    const preparedHome = (homePath: string | null): string | null => {
      if (normalizeCodexRuntimeSelection(this.store.getSettings()).host !== expectedAccountId) {
        throw new ManagedCodexHomeTemporarilyUnavailableError(
          'The selected Codex account changed during configuration preparation. Retry the launch.'
        )
      }
      return homePath
    }
    const selfContainedAccount = this.getSelfContainedManagedHostAccount()
    if (selfContainedAccount) {
      const perAccountHome = await this.prepareSelfContainedManagedHomeForLaunch(
        selfContainedAccount,
        options?.unavailableManagedHomePath,
        options?.deferConfigSync
      )
      if (perAccountHome) {
        return preparedHome(perAccountHome)
      }
      // Only the proven-invalid account above may have been cleared while preparing.
      expectedAccountId = null
      preparedHome(null)
    }
    if (this.isHostSystemDefaultRealHomeSelected(launchEnv)) {
      // System default launches use Tavro's persistent isolated CODEX_HOME instead of ~/.codex.
      this.copyMirrorLoginIntoEmptySystemHome()
      await this.reconcileLegacySharedHomeForRetainedPanes()
      const isolatedHomePath = await prepareTavroIsolatedCodexHomeForLaunch({
        sourceCodexHome: getSystemCodexHomePath()
      })
      if (options?.deferConfigSync) {
        options.deferConfigSync({
          runtimeHomePath: isolatedHomePath,
          systemHomePath: getSystemCodexHomePath()
        })
      }
      return preparedHome(isolatedHomePath)
    }
    this.invalidateBackfillAfterManagedSystemDefaultLaunch(launchEnv)
    this.syncForCurrentSelection(target, launchEnv)
    await syncCodexResourcesOffMain()
    if (options?.deferConfigSync) {
      options.deferConfigSync({
        runtimeHomePath: getTavroManagedCodexHomePath(),
        systemHomePath: getSystemCodexHomePath()
      })
    } else {
      await syncSystemConfigIntoManagedCodexHomeOffMain()
    }
    // Keep large history scans off the launch path.
    if (
      isCodexHistorySharedAcrossAccounts(this.store.getSettings()) &&
      !this.isHostHistorySourceInWsl()
    ) {
      void startSystemCodexSessionBridgeInBackground(
        {},
        resolveHostCodexSessionSourceHome(this.store.getSettings())
      )
    }
    return preparedHome(this.getRuntimeHomePath())
  }

  /** Resolve the launch home without side effects for catalog reads; null means real ~/.codex. */
  resolveHostCodexHomePathForLaunchReadOnly(launchEnv?: NodeJS.ProcessEnv): string | null {
    const selfContainedAccount = this.getSelfContainedManagedHostAccount()
    if (selfContainedAccount) {
      const resolved = this.resolveSelfContainedManagedHome(selfContainedAccount)
      if (resolved.kind === 'owned') {
        return resolved.homePath
      }
      if (resolved.kind === 'indeterminate') {
        // Keep reads under the selected account; an unreadable home cannot imply system default.
        throw new ManagedCodexHomeTemporarilyUnavailableError()
      }
      // Predict launch's route after deselection while leaving the selection untouched.
      return hasCustomCodexHomeOverrideForLaunch(launchEnv)
        ? resolveTavroManagedCodexHomePath()
        : resolveTavroIsolatedCodexHomePath()
    }
    // Avoid getRuntimeHomePath(), which creates the mirror directory.
    return this.isHostSystemDefaultRealHomeSelected(launchEnv)
      ? resolveTavroIsolatedCodexHomePath()
      : resolveTavroManagedCodexHomePath()
  }

  async prepareForCodexLaunchAsync(
    target?: CodexAccountSelectionTarget,
    launchEnv?: NodeJS.ProcessEnv,
    options?: CodexHomeLaunchOptions
  ): Promise<string | null> {
    if (target?.runtime !== 'wsl') {
      // Codex must start on linked history, so the launched home's pass finishes first; the
      // selection or the setting may change while it runs, so prepare until both held still.
      let prepared: string | null = null
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const account = this.getSelfContainedManagedHostAccount()
        const accountHome = account ? this.getTrustedSelfContainedManagedHomePath(account) : null
        const shared = isCodexHistorySharedAcrossAccounts(this.store.getSettings())
        if (!accountHome || `${accountHome}\0${shared}` === prepared) {
          break
        }
        await this.prepareAccountHistory(accountHome, { forLaunch: true })
        prepared = `${accountHome}\0${shared}`
      }
      this.prepareAllAccountHistoryInBackground()
      this.importCodexHistoryInBackground()
      return this.prepareForCodexLaunch(target, launchEnv, options)
    }
    const wslTarget = this.resolveWslDefaultTarget(target)
    // A passive restore reaches this before its hold (#35813); the probe, drain, sync and bridge
    // below would each start a stopped distro (E9). A user act passes and does them all.
    if (await blockedWslDistroForExec(wslTarget.wslDistro)) {
      return this.getWslCodexHomePathForSelection(wslTarget, { probeHome: false })
    }
    const distro = wslTarget.wslDistro?.trim()
    if (distro && process.platform === 'win32') {
      // Warm the guest-home cache off the main thread, so the sync reads below skip a 5 s wsl.exe.
      await getWslHomeAsync(distro)
    }
    const homePath = this.getWslCodexHomePathForSelection(wslTarget)
    // Drain potentially fresher retired-home credentials before the first direct-home spawn.
    await this.startLegacyWslAuthDrain(wslTarget, { throwOnFailure: true })
    // Codex must start on linked history (and the guest's sqlite_home line) in this home.
    await this.prepareWslAccountHistory(wslTarget, homePath)
    // WSL moves aren't counted, but an install with only WSL homes still reports how many.
    this.accountHistoryPasses.reportMoves()
    await this.syncWslConfigAndGlobalInstructionsForLaunch(wslTarget, homePath)
    return homePath
  }

  beginHostSystemDefaultSessionMigrationLaunch(
    _codexHomePath: string | null,
    _options: { reattached?: boolean; launchEnv?: NodeJS.ProcessEnv } = {}
  ): boolean | null {
    // System default sessions stay in the isolated home; publishing them into ~/.codex/sessions
    // would recreate BUG-054 pollution in the official Codex App.
    return null
  }

  isHostSystemDefaultSessionMigrationEligible(): boolean {
    return false
  }

  prepareHostSystemDefaultSessionMigrationPass(
    fullScanRequired = false,
    newFullScanRequest = false
  ): boolean {
    if (this.isHostHistorySourceInWsl()) {
      return false
    }
    const paths = resolveCodexSessionBackfillPaths(
      resolveHostCodexSessionSourceHome(this.store.getSettings())
    )
    const target = normalizeRuntimePathForComparison(paths.systemSessionsRoot)
    if (
      this.hostSystemDefaultSessionMigrationPending &&
      this.pendingHostSystemDefaultSessionMigrationTarget !== target
    ) {
      this.pendingHostSystemDefaultSessionMigrationNeedsFullScan = true
      this.pendingHostSystemDefaultSessionMigrationTarget = target
    }
    this.pendingHostSystemDefaultSessionMigrationNeedsFullScan ||= fullScanRequired
    if (this.pendingHostSystemDefaultSessionMigrationNeedsFullScan) {
      markCodexSessionBackfillMarkerNeedsFullScan(paths.markerPath, newFullScanRequest)
    }
    // Persist launch debt so force-quit recovery resumes the bounded walk.
    const markerOwesFullScan = markCodexSessionBackfillMarkerPending(
      paths.markerPath,
      paths.systemSessionsRoot
    )
    // Carry durable full-scan demand across restarts.
    this.pendingHostSystemDefaultSessionMigrationNeedsFullScan ||= markerOwesFullScan
    return this.pendingHostSystemDefaultSessionMigrationNeedsFullScan
  }

  finishHostSystemDefaultSessionMigrationPass(): void {
    this.hostSystemDefaultSessionMigrationPending = false
    this.pendingHostSystemDefaultSessionMigrationNeedsFullScan = false
    this.pendingHostSystemDefaultSessionMigrationTarget = null
  }
}
