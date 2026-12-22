import { probeTcpProxyEndpoint } from '../../network/managed/tcp-proxy-probe'
import { TavroShieldBlockedError } from './shield-types'
export const SHIELD_PROXY_TIMEOUT_MS = 80
export async function assertProxyReadyForLaunch(endpoint?: string) {
  const url = endpoint && URL.canParse(endpoint) ? new URL(endpoint) : null
  if (
    !url?.hostname ||
    url.port === '0' ||
    !['http:', 'https:', 'socks5:', 'socks5h:'].includes(url.protocol)
  ) {
    throw new TavroShieldBlockedError('SHIELD_NO_PROXY_CONFIGURED')
  }
  if (!(await probeTcpProxyEndpoint(url.href, SHIELD_PROXY_TIMEOUT_MS)).reachable) {
    throw new TavroShieldBlockedError('SHIELD_PROXY_UNREACHABLE')
  }
}
