import type { GlobalSettings } from '../../../shared/settings/global-settings-types'
import { normalizeNodeDistMirrorUrl } from '../../../shared/node-runtime/node-dist-mirror'
import {
  buildStructuredProxyServerUrl,
  normalizeProxyUrl,
  parseManualProxyInput,
  PROXY_URL_FAILURE_COPY,
  sanitizeNoProxyRules,
  serializeStructuredProxyConfig,
  validateStructuredProxyConfigInput
} from '../../../shared/network/network-proxy'

export function sanitizeNetworkSettings(
  args: Partial<GlobalSettings>,
  sanitized: Partial<GlobalSettings>
): void {
  if ('httpProxyUrl' in args) {
    if (args.httpProxyUrl != null && typeof args.httpProxyUrl !== 'string') {
      throw new Error(PROXY_URL_FAILURE_COPY.invalid)
    }
    const proxyUrl = parseManualProxyInput(args.httpProxyUrl)
    if (!proxyUrl.ok) {
      throw new Error(proxyUrl.message)
    }
    sanitized.httpProxyUrl = proxyUrl.value
    if (!('httpProxyConfig' in args)) {
      // A legacy URL write supersedes any stale structured profile.
      sanitized.httpProxyConfig = ''
    }
  }
  if ('httpProxyConfig' in args) {
    const config = validateStructuredProxyConfigInput(args.httpProxyConfig)
    if (!config.ok) {
      throw new Error(config.message)
    }
    if (config.value) {
      const derivedUrl = buildStructuredProxyServerUrl(
        config.value.defaultServer,
        config.value.proxyDnsViaSocks
      )
      const normalizedUrl = normalizeProxyUrl(derivedUrl)
      if (!normalizedUrl.ok || !normalizedUrl.value) {
        throw new Error(PROXY_URL_FAILURE_COPY.invalid)
      }
      sanitized.httpProxyConfig = serializeStructuredProxyConfig(config.value)
      sanitized.httpProxyUrl = normalizedUrl.value
    } else {
      sanitized.httpProxyConfig = ''
      if (!('httpProxyUrl' in args)) {
        sanitized.httpProxyUrl = ''
      }
    }
  }
  if ('httpProxyBypassRules' in args) {
    sanitized.httpProxyBypassRules = sanitizeNoProxyRules(args.httpProxyBypassRules, {
      separator: ';'
    })
  }
  if ('nodeDistMirrorUrl' in args) {
    sanitized.nodeDistMirrorUrl = normalizeNodeDistMirrorUrl(args.nodeDistMirrorUrl).value
  }
}
