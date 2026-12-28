import type { ShieldBinding } from '../../../shared/agent-accounts/managed-account-types'
import type { StructuredProxyConfig } from '../../../shared/network/structured-proxy-types'

export type ResolvedSeatbeltPaths = {
  home: string
  allowedWorkspacePaths: string[]
  tmpPaths: string[]
  sensitivePathGroups: string[][]
  personalPrivacyPathGroups: string[][]
  systemFingerprintPathGroups?: string[][]
  allowedUnixSocketPaths: string[]
}

export type ShieldPolicy = {
  isolationTier?: 'vm-isolation'
  vmProfile?: string
  tier: 'standard' | 'privacy-shield' | 'container'
  killSwitchEnabled: boolean
  driftGuardEnabled: boolean
  scrubEnvironment?: boolean
  blockPersonalPrivacyPaths?: boolean
  allowedWorkspacePaths: readonly string[]
  allowedLoopbackPorts: readonly number[]
  allowedUnixSocketPaths?: readonly string[]
  resolved?: ResolvedSeatbeltPaths
}

export type ShieldAccountRoute = {
  accountId: string
  accounts: readonly { id: string; shieldBinding?: ShieldBinding }[]
  config: StructuredProxyConfig
}

export type ShieldProvider = 'claude' | 'codex' | 'antigravity' | 'dsh' | 'grok' | 'acp'

export type ShieldLaunch = {
  vm?: { host: string; name: string; workspace: string; profile: string }
  policy: ShieldPolicy
  endpoint?: string
  provider?: ShieldProvider
  timezone?: string
  extraAllowedEnvKeys?: readonly string[]
  /** Host account directory of the active Claude/Codex account; the VM sync copies only its auth. */
  credentialHome?: string
}

export class TavroShieldBlockedError extends Error {
  constructor(
    readonly code:
      | 'SHIELD_VM_UNAVAILABLE'
      | 'SHIELD_PROXY_UNREACHABLE'
      | 'SHIELD_NO_PROXY_CONFIGURED'
      | 'SHIELD_PROXY_NOT_CONFIGURED'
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
