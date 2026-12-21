import type { ShieldBinding } from '../../../shared/agent-accounts/managed-account-types'
import type { StructuredProxyConfig } from '../../../shared/network/structured-proxy-types'
export type ShieldPolicy = {
  tier: 'standard' | 'privacy-shield' | 'container'
  killSwitchEnabled: boolean
  driftGuardEnabled: boolean
  allowedWorkspacePaths: readonly string[]
  allowedLoopbackPorts: readonly number[]
  allowedUnixSocketPaths?: readonly string[]
}
export type ShieldAccountRoute = {
  accountId: string
  accounts: readonly { id: string; shieldBinding?: ShieldBinding }[]
  config: StructuredProxyConfig
}
export type ShieldLaunch = {
  policy: ShieldPolicy
  endpoint?: string
  provider?: 'claude' | 'codex' | 'antigravity' | 'acp'
}
export class TavroShieldBlockedError extends Error {
  constructor(
    readonly code:
      | 'SHIELD_PROXY_UNREACHABLE'
      | 'SHIELD_NO_PROXY_CONFIGURED'
      | 'SHIELD_EXIT_DRIFT'
      | 'SHIELD_DNS_LEAK'
      | 'SHIELD_IPV6_LEAK'
      | 'SHIELD_EXIT_PROBE_FAILED'
      | 'SHIELD_PLATFORM_UNSUPPORTED',
    reason?: string
  ) {
    super(reason ?? code)
    this.name = 'TavroShieldBlockedError'
  }
}
