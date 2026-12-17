import type { Translate } from '@/i18n/use-translate'
import type {
  ProxyCliInstallEntry,
  ProxyCliInstallErrorCode,
  ProxyCliInstallOperation,
  ProxyCliInstallUrlFailureCode
} from '../../../../shared/network/proxy-cli-install'

export const ACTIVE_CLI_INSTALL_PHASES: readonly ProxyCliInstallOperation['phase'][] = [
  'preparing',
  'downloading',
  'installing',
  'verifying'
]

export function isCliInstallActive(
  operation: ProxyCliInstallOperation | null | undefined
): boolean {
  return Boolean(operation && ACTIVE_CLI_INSTALL_PHASES.includes(operation.phase))
}

export function formatCliInstallMegabytes(bytes: number): string {
  return (Math.max(0, bytes) / 1_000_000).toFixed(1)
}

export function cliInstallPhaseText(operation: ProxyCliInstallOperation, t: Translate): string {
  switch (operation.phase) {
    case 'preparing':
      return t('settings.agentProxy.cliInstall.phasePreparing', 'Preparing…')
    case 'downloading': {
      const total = operation.totalBytes
      if (total !== null && total > 0) {
        return operation.viaProxy
          ? t(
              'settings.agentProxy.cliInstall.downloadingProxyOf',
              'Downloading through proxy… {{done}} MB of {{total}} MB',
              {
                done: formatCliInstallMegabytes(operation.downloadedBytes),
                total: formatCliInstallMegabytes(total)
              }
            )
          : t(
              'settings.agentProxy.cliInstall.downloadingOf',
              'Downloading… {{done}} MB of {{total}} MB',
              {
                done: formatCliInstallMegabytes(operation.downloadedBytes),
                total: formatCliInstallMegabytes(total)
              }
            )
      }
      return operation.viaProxy
        ? t('settings.agentProxy.cliInstall.phaseDownloadingProxy', 'Downloading through proxy…')
        : t('settings.agentProxy.cliInstall.phaseDownloading', 'Downloading…')
    }
    case 'installing':
      return operation.viaProxy
        ? t('settings.agentProxy.cliInstall.phaseInstallingProxy', 'Installing through proxy…')
        : t('settings.agentProxy.cliInstall.phaseInstalling', 'Installing…')
    case 'verifying':
      return t('settings.agentProxy.cliInstall.phaseVerifying', 'Verifying installation…')
    case 'succeeded':
      return t('settings.agentProxy.cliInstall.phaseSucceeded', 'Installed')
    case 'cancelled':
      return t('settings.agentProxy.cliInstall.phaseCancelled', 'Cancelled')
    case 'failed':
      return t('settings.agentProxy.cliInstall.phaseFailed', 'Install failed')
  }
}

export function cliInstallErrorText(
  code: ProxyCliInstallErrorCode | undefined,
  t: Translate
): string {
  switch (code) {
    case 'invalidProxy':
      return t(
        'settings.agentProxy.cliInstall.errors.invalidProxy',
        'The proxy address is invalid. Check the network proxy settings above, then retry.'
      )
    case 'unsupportedPlatform':
      return t(
        'settings.agentProxy.cliInstall.errors.unsupportedPlatform',
        'This CLI installer is not available on this platform.'
      )
    case 'downloadFailed':
      return t(
        'settings.agentProxy.cliInstall.errors.downloadFailed',
        'The download failed. Check the proxy and network, then retry.'
      )
    case 'installFailed':
      return t(
        'settings.agentProxy.cliInstall.errors.installFailed',
        'The installer failed. Check the details and retry.'
      )
    case 'verificationFailed':
      return t(
        'settings.agentProxy.cliInstall.errors.verificationFailed',
        'The installer finished, but the CLI could not be found. Check PATH or retry.'
      )
    case 'timedOut':
      return t(
        'settings.agentProxy.cliInstall.errors.timedOut',
        'The installation timed out. Check the proxy and retry.'
      )
    case 'cancelled':
      return t('settings.agentProxy.cliInstall.errors.cancelled', 'Installation cancelled.')
    default:
      return t('settings.agentProxy.cliInstall.errors.unknown', 'Installation failed. Try again.')
  }
}

export function cliInstallErrorDetail(
  operation: ProxyCliInstallOperation,
  t: Translate
): string | null {
  if (operation.phase !== 'failed' || !operation.error) {
    return null
  }
  if (
    operation.errorCode === 'invalidProxy' ||
    operation.errorCode === 'unsupportedPlatform' ||
    operation.errorCode === 'cancelled' ||
    operation.errorCode === 'unknown'
  ) {
    return null
  }
  const primary = cliInstallErrorText(operation.errorCode, t)
  return operation.error === primary ? null : operation.error
}

export function cliInstallProxyUrlErrorText(
  code: ProxyCliInstallUrlFailureCode,
  t: Translate
): string {
  switch (code) {
    case 'tooLong':
      return t('settings.agentProxy.cliInstall.proxyUrlErrors.tooLong', 'Proxy URL is too long.')
    case 'invalid':
      return t('settings.agentProxy.cliInstall.proxyUrlErrors.invalid', 'Enter a valid proxy URL.')
    case 'unsupportedProtocol':
      return t(
        'settings.agentProxy.cliInstall.proxyUrlErrors.unsupportedProtocol',
        'Use an http, https, socks5, or socks5h proxy URL.'
      )
    case 'missingHost':
      return t(
        'settings.agentProxy.cliInstall.proxyUrlErrors.missingHost',
        'Proxy URL must include a host.'
      )
    case 'unsafeCharacters':
      return t(
        'settings.agentProxy.cliInstall.proxyUrlErrors.unsafeCharacters',
        'Proxy URL contains unsupported characters.'
      )
  }
}

export function cliInstallInstalledText(
  entry: ProxyCliInstallEntry,
  operation: ProxyCliInstallOperation | null | undefined,
  t: Translate
): string {
  const version = entry.installedVersion ?? operation?.installedVersion ?? null
  return version
    ? t('settings.agentProxy.cliInstall.installedWithVersion', 'Installed · {{version}}', {
        version
      })
    : t('settings.agentProxy.cliInstall.installed', 'Installed')
}
