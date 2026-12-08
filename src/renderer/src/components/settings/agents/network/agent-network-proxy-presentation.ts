import {
  PROXY_URL_FAILURE_COPY,
  type ProxyProbeResult,
  type ProxyUrlFailureCode
} from '../../../../../../shared/network/network-proxy'
import type { Translate } from '@/i18n/use-translate'

const LAST_MANUAL_PROXY_STORAGE_KEY = 'tavro:last-manual-proxy-url'

export type ProxyProbeApi = (input?: { candidateUrl?: string }) => Promise<ProxyProbeResult>

export function readRememberedManualProxyUrl(): string {
  try {
    return window.localStorage.getItem(LAST_MANUAL_PROXY_STORAGE_KEY)?.trim() ?? ''
  } catch {
    return ''
  }
}

export function rememberManualProxyUrl(value: string): void {
  const trimmed = value.trim()
  if (!trimmed) {
    return
  }
  try {
    window.localStorage.setItem(LAST_MANUAL_PROXY_STORAGE_KEY, trimmed)
  } catch {
    // Ignore storage quota or private-mode failures.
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
  if (probe.source === 'manual' && probe.endpoint) {
    if (probe.reachable === false) {
      return t(
        'settings.agentProxy.routeUnreachable',
        '{{address}} did not respond. Check the host, port, and proxy server.',
        { address: probe.endpoint }
      )
    }
    return t('settings.agentProxy.routeManual', 'Using manual proxy: {{address}}', {
      address: probe.endpoint
    })
  }
  if (probe.source === 'system' && probe.endpoint) {
    return t('settings.agentProxy.routeSystem', 'Using system proxy: {{address}}', {
      address: probe.endpoint
    })
  }
  if (probe.source === 'env' && probe.endpoint) {
    return t('settings.agentProxy.routeEnv', 'Using environment proxy: {{address}}', {
      address: probe.endpoint
    })
  }
  if (probe.source === 'local' && probe.endpoint) {
    return t('settings.agentProxy.routeLocal', 'Using local proxy app: {{address}}', {
      address: probe.endpoint
    })
  }
  return t('settings.agentProxy.routeDirect', 'Direct connection (no proxy detected)')
}

export async function runProxyProbeRequest(
  probeApi: ProxyProbeApi,
  input?: { candidateUrl?: string }
): Promise<ProxyProbeResult | null> {
  try {
    return await probeApi(input)
  } catch {
    return input?.candidateUrl
      ? {
          source: 'manual',
          endpoint: input.candidateUrl,
          reachable: false,
          latencyMs: null,
          detectedCandidate: null
        }
      : null
  }
}
