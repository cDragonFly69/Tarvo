import { access } from 'node:fs/promises'
import { join } from 'node:path'
import { homedir } from 'node:os'
import type { SshTarget } from '../../../shared/remote-runtime/ssh/ssh-types'
import { expandSshConfigIncludes } from './ssh-config-include-expander'
import {
  RustRemoteBridgeError,
  parseSshConfigAliasClaimsViaRust,
  parseSshConfigViaRust
} from './rust-remote-ssh-bridge'

export type SshConfigHost = {
  host: string
  hostname?: string
  port?: number
  user?: string
  identityFile?: string
  identityAgent?: string
  identitiesOnly?: boolean
  gssapiAuthentication?: boolean
  proxyCommand?: string
  proxyUseFdpass?: boolean
  proxyJump?: string
}

/** Parse concrete OpenSSH Host aliases, including multi-pattern blocks; exclude wildcard-only targets. */
export function parseSshConfig(content: string): SshConfigHost[] {
  return parseSshConfigViaRust(content, homedir(), process.env.ProgramData, process.platform)
}

/** Keep raw patterns and Match presence for alias claims; import parsing intentionally drops routes that cannot become concrete targets. */
export type SshConfigAliasClaims = {
  hostPatternGroups: string[][]
  hasMatchBlock: boolean
}

export function parseSshConfigAliasClaims(content: string): SshConfigAliasClaims {
  return parseSshConfigAliasClaimsViaRust(content)
}

/** Read and parse the user's ~/.ssh/config file. Returns empty array if not found. */
export async function loadUserSshConfig(): Promise<SshConfigHost[]> {
  return (await loadUserSshConfigWithText()).hosts
}

/** The parsed hosts plus the Include-expanded text, which fingerprints the config for `ssh -G` caching. */
export async function loadUserSshConfigWithText(): Promise<{
  hosts: SshConfigHost[]
  text: string
}> {
  const configPath = join(homedir(), '.ssh', 'config')
  try {
    await access(configPath)
  } catch {
    return { hosts: [], text: '' }
  }

  try {
    const text = await expandSshConfigIncludes(configPath)
    return { hosts: parseSshConfig(text), text }
  } catch (error) {
    if (error instanceof RustRemoteBridgeError) {
      throw error
    }
    console.warn(`[ssh] Failed to read SSH config at ${configPath}`)
    return { hosts: [], text: '' }
  }
}

/** Convert parsed SSH config hosts into SshTarget objects for import. */
export function sshConfigHostsToTargets(
  hosts: SshConfigHost[],
  existingTargetHosts: Set<string>
): SshTarget[] {
  const targets: SshTarget[] = []
  const seenLabels = new Set(existingTargetHosts)

  for (const entry of hosts) {
    const effectiveHost = entry.hostname || entry.host
    const label = entry.host

    if (seenLabels.has(label)) {
      continue
    }
    seenLabels.add(label)

    targets.push({
      id: `ssh-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      label,
      configHost: entry.host,
      host: effectiveHost,
      port: entry.port ?? 22,
      username: entry.user ?? '',
      identityFile: entry.identityFile,
      identityAgent: entry.identityAgent,
      identitiesOnly: entry.identitiesOnly,
      gssapiAuthentication: entry.gssapiAuthentication,
      proxyCommand: entry.proxyCommand,
      jumpHost: entry.proxyJump
    })
  }

  return targets
}
