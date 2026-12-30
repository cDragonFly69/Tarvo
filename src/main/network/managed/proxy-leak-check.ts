import type { ClaudeLeakHealthCheckItem } from '../../../shared/network/managed-network'
import type { NetworkLeakResult } from '../../../shared/security/network-monitor-types'
import { checkGlobalIpv6, checkSystemDns } from './claude-leak-health'

/** Whether the system resolver or a public IPv6 address can show this machine past its proxy. */
export async function checkProxyLeaks(
  proxy: { configured: boolean; strict: boolean },
  options?: { forceRefresh?: boolean }
): Promise<NetworkLeakResult> {
  if (!proxy.configured) {
    return { dnsLeak: false, ipv6Leak: false }
  }
  // Strict proxy pins every route, so a warning about the machine itself is advisory.
  const leaks = ({ status }: ClaudeLeakHealthCheckItem): boolean =>
    status === 'error' || (status === 'warn' && !proxy.strict)
  return { dnsLeak: leaks(await checkSystemDns(options)), ipv6Leak: leaks(checkGlobalIpv6()) }
}
