import type { GlobalSettings } from '../../../shared/settings/global-settings-types'
import { normalizeNodeDistMirrorUrl } from '../../../shared/node-runtime/node-dist-mirror'
import {
  normalizeProxyBypassRules,
  parseManualProxyInput,
  PROXY_URL_FAILURE_COPY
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
  }
  if ('httpProxyBypassRules' in args) {
    sanitized.httpProxyBypassRules = normalizeProxyBypassRules(args.httpProxyBypassRules)
  }
  if ('nodeDistMirrorUrl' in args) {
    sanitized.nodeDistMirrorUrl = normalizeNodeDistMirrorUrl(args.nodeDistMirrorUrl).value
  }
}
