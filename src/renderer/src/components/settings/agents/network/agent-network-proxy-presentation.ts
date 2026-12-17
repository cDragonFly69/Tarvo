import {
  PROXY_URL_FAILURE_COPY,
  STRUCTURED_PROXY_FAILURE_COPY,
  normalizeProxyUrl,
  type ProxyProbeResult,
  type ProxyUrlFailureCode,
  type StructuredProxyFailureCode
} from '../../../../../../shared/network/network-proxy'
import type { Translate } from '@/i18n/use-translate'

const LAST_MANUAL_PROXY_STORAGE_KEY = 'tavro:last-manual-proxy-url'

export function uncredentialedProxyUrl(value: string): string {
  const parsed = normalizeProxyUrl(value)
  return parsed.ok && !parsed.value.includes('@') ? parsed.value : ''
}

export function readRememberedManualProxyUrl(): string {
  try {
    const saved = window.localStorage.getItem(LAST_MANUAL_PROXY_STORAGE_KEY)
    if (!saved) {
      return ''
    }
    const url = uncredentialedProxyUrl(saved)
    if (!url) {
      window.localStorage.removeItem(LAST_MANUAL_PROXY_STORAGE_KEY)
    }
    return url
  } catch {
    return ''
  }
}

export function rememberManualProxyUrl(value: string): void {
  const url = uncredentialedProxyUrl(value)
  try {
    if (url) {
      window.localStorage.setItem(LAST_MANUAL_PROXY_STORAGE_KEY, url)
    } else {
      window.localStorage.removeItem(LAST_MANUAL_PROXY_STORAGE_KEY)
    }
  } catch {
    // Remembering the last address is optional when storage is unavailable.
  }
}

export function proxyErrorText(code: ProxyUrlFailureCode, t: Translate): string {
  switch (code) {
    case 'tooLong':
      return t('settings.network.proxyUrlErrors.tooLong', PROXY_URL_FAILURE_COPY.tooLong)
    case 'invalid':
      return t('settings.network.proxyUrlErrors.invalid', PROXY_URL_FAILURE_COPY.invalid)
    case 'unsupportedProtocol':
      return t(
        'settings.network.proxyUrlErrors.unsupportedProtocol',
        PROXY_URL_FAILURE_COPY.unsupportedProtocol
      )
    case 'missingHost':
      return t('settings.network.proxyUrlErrors.missingHost', PROXY_URL_FAILURE_COPY.missingHost)
  }
}

export function describeProbeRoute(probe: ProxyProbeResult, t: Translate): string {
  if (probe.reachable === false && probe.endpoint) {
    return t(
      'settings.agentProxy.routeUnreachable',
      '{{address}} did not respond. Check the host, port, and proxy server.',
      { address: probe.endpoint }
    )
  }
  if (probe.source === 'manual' && probe.endpoint) {
    return t('settings.agentProxy.routeManual', 'Manual proxy {{address}}', {
      address: probe.endpoint
    })
  }
  if (probe.source === 'system' && probe.endpoint) {
    return t('settings.agentProxy.routeSystem', 'System proxy {{address}}', {
      address: probe.endpoint
    })
  }
  if (probe.source === 'env' && probe.endpoint) {
    return t('settings.agentProxy.routeEnv', 'Environment proxy {{address}}', {
      address: probe.endpoint
    })
  }
  if (probe.source === 'local' && probe.endpoint) {
    return t('settings.agentProxy.routeLocal', 'Local port detected at {{address}} (not applied)', {
      address: probe.endpoint
    })
  }
  return probe.source === 'none'
    ? t('settings.agentProxy.routeDirect', 'No proxy detected')
    : t('settings.agentProxy.checkFailed', 'Could not check the proxy. Try again.')
}

export function structuredProxyErrorText(code: StructuredProxyFailureCode, t: Translate): string {
  switch (code) {
    case 'invalidConfig':
      return t(
        'settings.agentProxy.form.errors.invalidConfig',
        STRUCTURED_PROXY_FAILURE_COPY.invalidConfig
      )
    case 'unsupportedProtocol':
      return t(
        'settings.agentProxy.form.errors.unsupportedProtocol',
        STRUCTURED_PROXY_FAILURE_COPY.unsupportedProtocol
      )
    case 'missingHost':
      return t(
        'settings.agentProxy.form.errors.missingHost',
        STRUCTURED_PROXY_FAILURE_COPY.missingHost
      )
    case 'invalidHost':
      return t(
        'settings.agentProxy.form.errors.invalidHost',
        STRUCTURED_PROXY_FAILURE_COPY.invalidHost
      )
    case 'invalidPort':
      return t(
        'settings.agentProxy.form.errors.invalidPort',
        STRUCTURED_PROXY_FAILURE_COPY.invalidPort
      )
    case 'invalidCredentials':
      return t(
        'settings.agentProxy.form.errors.invalidCredentials',
        STRUCTURED_PROXY_FAILURE_COPY.invalidCredentials
      )
    case 'invalidOverride':
      return t(
        'settings.agentProxy.form.errors.invalidOverride',
        STRUCTURED_PROXY_FAILURE_COPY.invalidOverride
      )
    case 'tooLong':
      return t('settings.agentProxy.form.errors.tooLong', STRUCTURED_PROXY_FAILURE_COPY.tooLong)
  }
}
