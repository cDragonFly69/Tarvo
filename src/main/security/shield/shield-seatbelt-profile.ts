import { buildVmExecCommand } from './vm/shield-vm-orchestrator'
import { realpath } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join, normalize, resolve } from 'node:path'
import { errnoCodeOrUnknown } from '../../../shared/errors/errno-code'
import {
  PERSONAL_PRIVACY_HOME_PATHS,
  SENSITIVE_HOME_PATHS,
  SYSTEM_FINGERPRINT_HOME_PATHS,
  SYSTEM_FINGERPRINT_PROBE_BINARIES,
  SYSTEM_FINGERPRINT_SYSTEM_PATHS,
  shieldEnvironment
} from './shield-policy'
import {
  TavroShieldBlockedError,
  type ResolvedSeatbeltPaths,
  type ShieldLaunch,
  type ShieldPolicy
} from './shield-types'

function validatePath(path: string) {
  if (!isAbsolute(path) || path.includes('\0') || path.split('/').includes('..')) {
    throw new Error('Invalid Shield path')
  }
}

async function canonicalAsync(path: string, denied = false): Promise<string> {
  validatePath(path)
  try {
    return await realpath(path)
  } catch (error) {
    const code = errnoCodeOrUnknown(error)
    // macOS privacy controls may hide a denied browser directory even from realpath.
    const protectedPath = denied && (code === 'EPERM' || code === 'EACCES')
    if ((code !== 'ENOENT' && !protectedPath) || dirname(path) === path) {
      throw error
    }
    return join(await canonicalAsync(dirname(path), denied), basename(path))
  }
}

function lexicalCanonical(path: string): string {
  validatePath(path)
  return normalize(path)
}

function subtree(path: string) {
  return `(subpath ${JSON.stringify(path)})`
}

async function resolveHomeGroups(
  home: string,
  canonicalHome: string,
  names: readonly string[]
): Promise<string[][]> {
  return Promise.all(
    names.map(async (name) => {
      const target = join(canonicalHome, name)
      const paths = new Set([resolve(home, name), target, await canonicalAsync(target, true)])
      return Array.from(paths)
    })
  )
}

function lexicalHomeGroups(home: string, names: readonly string[]): string[][] {
  return names.map((name) => [resolve(home, name)])
}

export async function resolveSeatbeltPaths(
  policy: ShieldPolicy,
  home = homedir()
): Promise<ResolvedSeatbeltPaths> {
  const canonicalHome = await canonicalAsync(home)
  const [
    allowedWorkspacePaths,
    tmpPaths,
    sensitivePathGroups,
    personalPrivacyPathGroups,
    systemFingerprintPathGroups,
    allowedUnixSocketPaths
  ] = await Promise.all([
    Promise.all(policy.allowedWorkspacePaths.map((p) => canonicalAsync(p))),
    Promise.all(['/tmp', tmpdir()].map((p) => canonicalAsync(p))),
    policy.tier !== 'standard'
      ? resolveHomeGroups(home, canonicalHome, SENSITIVE_HOME_PATHS)
      : Promise.resolve([]),
    policy.tier !== 'standard' && policy.blockPersonalPrivacyPaths !== false
      ? resolveHomeGroups(home, canonicalHome, PERSONAL_PRIVACY_HOME_PATHS)
      : Promise.resolve([]),
    policy.tier !== 'standard'
      ? resolveHomeGroups(home, canonicalHome, SYSTEM_FINGERPRINT_HOME_PATHS)
      : Promise.resolve([]),
    Promise.all(
      (policy.allowedUnixSocketPaths ?? []).map(async (p) => {
        validatePath(p)
        // Resolve the parent only. A symlink at the socket name must not authorize its target.
        return join(await canonicalAsync(dirname(p)), basename(p))
      })
    )
  ])
  return {
    home: canonicalHome,
    allowedWorkspacePaths,
    tmpPaths,
    sensitivePathGroups,
    personalPrivacyPathGroups,
    systemFingerprintPathGroups,
    allowedUnixSocketPaths
  }
}

export async function prepareSeatbeltPolicy(
  policy: ShieldPolicy,
  home = homedir()
): Promise<ShieldPolicy> {
  const resolved = await resolveSeatbeltPaths(policy, home)
  return { ...policy, resolved }
}

export function isSeatbeltAvailable(): boolean {
  return process.platform === 'darwin'
}

export function seatbeltProfile(
  policy: ShieldPolicy,
  home = homedir(),
  resolvedOverride?: ResolvedSeatbeltPaths
) {
  const resolved = resolvedOverride ?? policy.resolved
  const rules = ['(version 1)', '(allow default)']
  if (policy.tier !== 'standard') {
    const workspacePaths = resolved
      ? resolved.allowedWorkspacePaths
      : policy.allowedWorkspacePaths.map(lexicalCanonical)
    const tmpPaths = resolved ? resolved.tmpPaths : ['/tmp', tmpdir()].map(lexicalCanonical)
    const writable = [...workspacePaths, ...tmpPaths].map(subtree)
    rules.push('(deny file-write*)', `(allow file-write* (subpath "/dev") ${writable.join(' ')})`)

    if (policy.blockPersonalPrivacyPaths !== false) {
      const privacyGroups = resolved
        ? resolved.personalPrivacyPathGroups
        : lexicalHomeGroups(home, PERSONAL_PRIVACY_HOME_PATHS)
      for (const group of privacyGroups) {
        rules.push(`(deny file-read* file-write* ${group.map(subtree).join(' ')})`)
      }
    }

    // Explicit workspace paths take precedence over personal privacy denials (e.g. project under ~/Desktop).
    if (workspacePaths.length > 0) {
      rules.push(`(allow file-read* file-write* ${workspacePaths.map(subtree).join(' ')})`)
    }

    // Sensitive credential directories remain denied even if located inside an allowed workspace.
    const sensitiveGroups = resolved
      ? resolved.sensitivePathGroups
      : lexicalHomeGroups(home, SENSITIVE_HOME_PATHS)
    for (const group of sensitiveGroups) {
      rules.push(`(deny file-read* file-write* ${group.map(subtree).join(' ')})`)
    }

    // Block non-dev macOS hardware/network fingerprint probes and host locale/network preference files.
    rules.push(
      `(deny process-exec ${SYSTEM_FINGERPRINT_PROBE_BINARIES.map((p) => `(literal ${JSON.stringify(p)})`).join(' ')})`
    )
    rules.push(
      `(deny file-read* ${SYSTEM_FINGERPRINT_SYSTEM_PATHS.map((p) => `(literal ${JSON.stringify(p)})`).join(' ')})`
    )
    const fingerprintGroups = resolved?.systemFingerprintPathGroups
      ? resolved.systemFingerprintPathGroups
      : lexicalHomeGroups(home, SYSTEM_FINGERPRINT_HOME_PATHS)
    for (const group of fingerprintGroups) {
      rules.push(`(deny file-read* ${group.map(subtree).join(' ')})`)
    }
  }
  if (policy.killSwitchEnabled) {
    rules.push('(deny network-outbound)')
    const socketPaths = resolved
      ? resolved.allowedUnixSocketPaths
      : (policy.allowedUnixSocketPaths ?? []).map((p) => {
          validatePath(p)
          return join(lexicalCanonical(dirname(p)), basename(p))
        })
    for (const socket of socketPaths) {
      rules.push(
        `(allow network-outbound (remote unix-socket (literal ${JSON.stringify(socket)})))`
      )
    }
    for (const root of ['/var/run', '/private/var/run']) {
      rules.push(`(deny network-outbound (remote unix-socket (subpath "${root}")))`)
    }
    for (const port of policy.allowedLoopbackPorts) {
      if (!Number.isInteger(port) || port < 1 || port > 65535) {
        throw new Error('Invalid Shield port')
      }
      rules.push(`(allow network-outbound (remote tcp "localhost:${port}"))`)
    }
  }
  return rules.join('\n')
}

export function wrapSpawnWithShield(
  file: string,
  args: string[],
  env: NodeJS.ProcessEnv,
  launch?: ShieldLaunch,
  tty = false,
  cwd?: string
) {
  if (!launch) {
    return { file, args, env }
  }
  const { policy } = launch
  if (policy.isolationTier === 'vm-isolation') {
    return buildVmExecCommand(file, args, launch, tty, env, cwd)
  }
  const clean = shieldEnvironment(env, launch)
  if (policy.tier === 'standard' && !policy.killSwitchEnabled) {
    return { file, args, env: clean }
  }
  if (process.platform !== 'darwin' || policy.tier === 'container') {
    throw new TavroShieldBlockedError('SHIELD_PLATFORM_UNSUPPORTED')
  }
  return {
    file: '/usr/bin/sandbox-exec',
    args: ['-p', seatbeltProfile(policy), file, ...args],
    env: clean
  }
}
