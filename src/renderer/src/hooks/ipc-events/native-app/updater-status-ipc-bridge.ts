import { toast } from 'sonner'
import type { UpdateStatus } from '../../../../../shared/updater/update-status-types'
import { translate } from '@/i18n/i18n'
import { selectAppRailVisible } from '@/components/app-rail/app-rail-layout'
import { shouldMountUpdateCardForStatus } from '@/app-shell/root-surfaces/update-notification-visibility'
import { updaterMessageText } from '@/app-shell/updates/updater-message-copy'
import { useAppStore } from '../../../store/index'

const AUTOMATIC_UPDATE_TOAST_ID = 'automatic-desktop-update'
const RAIL_UPDATE_CHECK_TOAST_ID = 'rail-update-check-feedback'

function applyUpdaterStatus(status: UpdateStatus): void {
  const { updateStatus: previous, setUpdateStatus, settings, activeView } = useAppStore.getState()
  const appRailVisible = selectAppRailVisible({ settings })
  setUpdateStatus(status)
  if (
    status.state === 'checking' ||
    status.state === 'available' ||
    status.state === 'downloading'
  ) {
    toast.dismiss(RAIL_UPDATE_CHECK_TOAST_ID)
  } else if (appRailVisible && !shouldMountUpdateCardForStatus(status, true)) {
    const settledFromCheck = previous.state === 'checking'
    const failedTransfer =
      status.state === 'error' &&
      !status.automaticDownload &&
      (previous.state === 'downloading' ||
        (previous.state === 'downloaded' && Boolean(previous.installing)))
    if (
      settledFromCheck &&
      activeView !== 'settings' &&
      status.state === 'not-available' &&
      status.userInitiated === true &&
      !status.unsupportedSystemUpdate
    ) {
      toast.success(translate('appRail.updates.upToDate', '当前已是最新版本'), {
        id: RAIL_UPDATE_CHECK_TOAST_ID
      })
    } else if (
      status.state === 'error' &&
      ((settledFromCheck && status.userInitiated === true && activeView !== 'settings') ||
        failedTransfer)
    ) {
      const message = updaterMessageText(status)
      if (status.messageCode === 'releaseNotReady') {
        toast.info(message, { id: RAIL_UPDATE_CHECK_TOAST_ID })
      } else {
        toast.error(message, { id: RAIL_UPDATE_CHECK_TOAST_ID })
      }
    }
  }
  if (status.automaticDownload && status.state === 'downloading') {
    if (!previous.automaticDownload || previous.state !== 'downloading') {
      toast.info(
        translate('updates.automatic.downloading', 'Downloading Tavro {{version}}…', {
          version: status.version
        }),
        { id: AUTOMATIC_UPDATE_TOAST_ID }
      )
    }
  } else if (status.automaticDownload && status.state === 'downloaded' && status.installing) {
    if (!previous.automaticDownload || previous.state !== 'downloaded' || !previous.installing) {
      toast.loading(
        translate('updates.automatic.installing', 'Installing Tavro {{version}}…', {
          version: status.version
        }),
        {
          id: AUTOMATIC_UPDATE_TOAST_ID,
          description: translate(
            'updates.automatic.restarting',
            'Tavro will restart automatically.'
          )
        }
      )
    }
  } else if (previous.automaticDownload) {
    toast.dismiss(AUTOMATIC_UPDATE_TOAST_ID)
  }
}

/** Installs updater listeners in their historical snapshot-before-push order. */
export function registerUpdaterStatusIpcBridge(unsubs: (() => void)[]): void {
  // Current behavior intentionally permits the initial snapshot to overwrite an earlier push.
  window.api.updater.getStatus().then(applyUpdaterStatus)

  unsubs.push(window.api.updater.onStatus(applyUpdaterStatus))
  unsubs.push(
    window.api.updater.onClearDismissal(() => {
      useAppStore.getState().clearDismissedUpdateVersion()
    })
  )
}
