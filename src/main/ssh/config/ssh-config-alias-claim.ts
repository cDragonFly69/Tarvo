import { existsSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { expandSshConfigIncludes } from './ssh-config-include-expander'
import { parseSshConfigAliasClaims, type SshConfigAliasClaims } from './ssh-config-parser'
import { RustRemoteBridgeError, sshConfigMayClaimAliasViaRust } from './rust-remote-ssh-bridge'

/** False alone proves the alias is unclaimed and permits override; unreadable config, Match blocks, negations and possible matches must return true. */
export function sshConfigMayClaimAlias(
  alias: string,
  claims: SshConfigAliasClaims | null
): boolean {
  return sshConfigMayClaimAliasViaRust(alias, claims)
}

// Bound staleness of Includes without re-expanding them for every remote command.
const CLAIM_CACHE_TTL_MS = 5_000

let cachedClaims: { key: string; readAt: number; claims: SshConfigAliasClaims } | null = null

/** Null means unreadable/absent, not proof of an empty config. */
function loadUserSshConfigAliasClaims(): SshConfigAliasClaims | null {
  const configPath = join(homedir(), '.ssh', 'config')
  try {
    if (!existsSync(configPath)) {
      return null
    }
    // Root metadata alone misses Include edits, so also expire by TTL.
    const stats = statSync(configPath)
    const key = `${stats.mtimeMs}:${stats.size}`
    const now = Date.now()
    if (cachedClaims?.key === key && now - cachedClaims.readAt < CLAIM_CACHE_TTL_MS) {
      return cachedClaims.claims
    }
    const claims = parseSshConfigAliasClaims(expandSshConfigIncludes(configPath))
    cachedClaims = { key, readAt: now, claims }
    return claims
  } catch (error) {
    if (error instanceof RustRemoteBridgeError) {
      throw error
    }
    return null
  }
}

export function mayUserSshConfigClaimAlias(alias: string): boolean {
  return sshConfigMayClaimAlias(alias, loadUserSshConfigAliasClaims())
}
