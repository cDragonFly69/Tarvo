import { app } from 'electron'
import type { UpdateDownloadedEvent } from 'electron-updater'
import {
  resolveLinuxPackageDownloadedStatus,
  shouldIgnoreDownloadedUpdateEvent
} from '../linux-package/linux-package-downloaded-status'
import * as linuxPackageRecovery from '../linux-package/linux-package-update-recovery'
import {
  getLinuxPackageTypeAsync,
  type LinuxPackageType
} from '../linux-package/linux-update-package-type'
import { holdMacInstallerReady, isMacInstallerReady } from '../mac-install/updater-mac-install'
import { compareVersions } from '../releases/updater-fallback'
import type { UpdaterHandlerContext } from '../updater-handler-context'
import { recordUpdaterLifecycle } from '../updater-lifecycle-diagnostics'
import {
  verifyDownloadedUpdateEvent,
  type DownloadedUpdateEventVerification
} from './updater-download-verify'

/** Publishes a finished download only once its bytes are verified. */
export function registerDownloadedUpdateHandler(
  {
    autoUpdater,
    clearBackgroundCheckLaunchPending,
    clearAvailableUpdateContext,
    getCurrentStatus,
    getKnownReleaseUrl,
    getPendingInstallVersion,
    isLocalBuildCheck,
    isPinnedBuildCheck,
    isMacStagingDeferredToInstall,
    shouldAcceptDownloadedUpdate,
    watchMacStaging,
    sendStatus
  }: UpdaterHandlerContext,
  /** Unpacks a downloaded AppImage; `isUpdateDownload` keeps it from executing anything else. */
  preExtractAppImage: (
    downloadedFile: string,
    isUpdateDownload: (filePath: string) => Promise<boolean>
  ) => Promise<unknown>
): void {
  // An older download can finish after a new target replaces it.
  const acceptsDownloadedVersion = (version: string): boolean =>
    shouldAcceptDownloadedUpdate(
      version,
      shouldIgnoreDownloadedUpdateEvent(getCurrentStatus(), version, getPendingInstallVersion())
    )

  autoUpdater.on('update-downloaded', (info) => {
    if (!acceptsDownloadedVersion(info.version)) {
      return
    }
    clearBackgroundCheckLaunchPending()
    if (
      !isLocalBuildCheck() &&
      !isPinnedBuildCheck() &&
      compareVersions(info.version, app.getVersion()) <= 0
    ) {
      clearAvailableUpdateContext()
      linuxPackageRecovery.clearTrackedLinuxPackageArtifact()
      sendStatus({ state: 'not-available' })
      return
    }
    const releaseMacInstallerReady = holdMacInstallerReady()
    void Promise.all([verifyDownloadedUpdateEvent(info), getLinuxPackageTypeAsync()])
      .then(([verification, packageType]) => {
        // A new check, target or policy may have replaced this download while it was hashed.
        if (acceptsDownloadedVersion(info.version)) {
          publishVerifiedDownload(info, verification, packageType)
        }
      })
      .finally(releaseMacInstallerReady)
  })

  const publishVerifiedDownload = (
    info: UpdateDownloadedEvent,
    verification: DownloadedUpdateEventVerification,
    packageType: LinuxPackageType
  ): void => {
    if (!verification.ok) {
      linuxPackageRecovery.clearTrackedLinuxPackageArtifact()
      sendStatus(verification.status)
      return
    }
    const macInstallerReady = process.platform === 'darwin' ? isMacInstallerReady() : true
    recordUpdaterLifecycle('update_downloaded', { version: info.version, macInstallerReady })
    // Launch the updated daemon from its unpacked runtime, not the mounted AppImage.
    void preExtractAppImage(info.downloadedFile, (filePath) =>
      linuxPackageRecovery.isInUpdaterPendingCache(filePath)
    )
    const linuxPackageStatus = resolveLinuxPackageDownloadedStatus(info, packageType)
    if (linuxPackageStatus) {
      sendStatus(linuxPackageStatus)
      return
    }
    // Squirrel must finish staging before macOS can install.
    if (process.platform === 'darwin' && !macInstallerReady && !isMacStagingDeferredToInstall()) {
      recordUpdaterLifecycle('macos_waiting_for_squirrel', { version: info.version })
      watchMacStaging(info.version)
      sendStatus({ state: 'downloading', percent: 100, version: info.version })
      return
    }
    sendStatus({ state: 'downloaded', version: info.version, releaseUrl: getKnownReleaseUrl() })
  }
}
