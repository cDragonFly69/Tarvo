import type { UpdateStatus } from '../../../../shared/updater/update-status-types'
import {
  isWindowsSignatureCheckUnavailableFailure,
  isWindowsSignatureMismatchFailure
} from '../../../../shared/updater/updater-windows-signature-check'
import { isHttp2ProtocolError } from '../../components/maintenance/update-card/update-card-visibility'

export function shouldMountUpdateCardForStatus(
  status: UpdateStatus,
  appRailVisible = false
): boolean {
  if (status.state === 'idle') {
    return false
  }
  if (!appRailVisible) {
    if (status.state === 'checking' || status.state === 'not-available') {
      return status.userInitiated === true
    }
    return true
  }
  // When the app rail is visible, AppRailAccountMenu and AppRailUpdateButton own normal check/download/restart UX.
  if (status.requiredByTeam || status.requiredByTavro) {
    return true
  }
  if ((status.state === 'downloaded' || status.state === 'error') && status.installOnQuit) {
    return true
  }
  switch (status.state) {
    case 'checking':
    case 'downloading':
    case 'downloaded':
      return false
    case 'not-available':
      return status.userInitiated === true && Boolean(status.unsupportedSystemUpdate)
    case 'available':
      return status.externallyManaged === true
    case 'error':
      return (
        status.source === 'local' ||
        status.recovery?.kind === 'linux-package-install' ||
        Boolean(status.installBlock) ||
        isHttp2ProtocolError(status.message) ||
        isWindowsSignatureMismatchFailure(status.message) ||
        isWindowsSignatureCheckUnavailableFailure(status.message) ||
        (status.version !== undefined && status.retryable === false)
      )
  }
}
