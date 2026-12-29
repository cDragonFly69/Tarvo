import { stat } from 'node:fs/promises'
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

type ReadClaims = { key: string; readAt: number; claims: SshConfigAliasClaims }

let latestClaims: ReadClaims | null = null
let readingClaims: Promise<SshConfigAliasClaims | null> | null = null

/** Null means unreadable/absent, not proof of an empty config. */
async function readUserSshConfigAliasClaims(): Promise<SshConfigAliasClaims | null> {
  const configPath = join(homedir(), '.ssh', 'config')
  try {
    // Root metadata alone misses Include edits, so also expire by TTL.
    const stats = await stat(configPath)
    const key = `${configPath}:${stats.mtimeMs}:${stats.size}`
    const readAt = Date.now()
    if (latestClaims?.key === key && readAt - latestClaims.readAt < CLAIM_CACHE_TTL_MS) {
      return latestClaims.claims
    }
    const claims = parseSshConfigAliasClaims(await expandSshConfigIncludes(configPath))
    latestClaims = { key, readAt, claims }
    return claims
  } catch (error) {
    if (error instanceof RustRemoteBridgeError) {
      throw error
    }
    latestClaims = null
    return null
  }
}

function loadUserSshConfigAliasClaims(): Promise<SshConfigAliasClaims | null> {
  readingClaims ??= readUserSshConfigAliasClaims().finally(() => {
    readingClaims = null
  })
  return readingClaims
}

export async function mayUserSshConfigClaimAlias(alias: string): Promise<boolean> {
  return sshConfigMayClaimAlias(alias, await loadUserSshConfigAliasClaims())
}

/** For argument builders that cannot wait: answers from the last read, which connecting performs
 *  first, and rereads behind the call so a config edit reaches the next command. */
export function mayLastReadSshConfigClaimAlias(alias: string): boolean {
  void loadUserSshConfigAliasClaims().catch(() => {})
  return sshConfigMayClaimAlias(alias, latestClaims?.claims ?? null)
}
