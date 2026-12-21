import { realpathSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { errnoCodeOrUnknown } from '../../../shared/errors/errno-code'
import { SENSITIVE_HOME_PATHS, shieldEnvironment } from './shield-policy'
import { TavroShieldBlockedError, type ShieldLaunch, type ShieldPolicy } from './shield-types'

function validatePath(path: string) {
  if (!isAbsolute(path) || path.includes('\0') || path.split('/').includes('..')) {
    throw new Error('Invalid Shield path')
  }
}
function canonical(path: string, denied = false): string {
  validatePath(path)
  try {
    return realpathSync.native(path)
  } catch (error) {
    const code = errnoCodeOrUnknown(error)
    // macOS privacy controls may hide a denied browser directory even from realpath.
    const protectedPath = denied && (code === 'EPERM' || code === 'EACCES')
    if ((code !== 'ENOENT' && !protectedPath) || dirname(path) === path) {
      throw error
    }
    return join(canonical(dirname(path), denied), basename(path))
  }
}
function subtree(path: string) {
  return `(subpath ${JSON.stringify(path)})`
}
export function seatbeltProfile(policy: ShieldPolicy, home = homedir()) {
  const rules = ['(version 1)', '(allow default)']
  if (policy.tier !== 'standard') {
    const writable = [...policy.allowedWorkspacePaths, '/tmp', tmpdir()].map((path) =>
      subtree(canonical(path))
    )
    rules.push('(deny file-write*)', `(allow file-write* (subpath "/dev") ${writable.join(' ')})`)
    const root = canonical(home)
    for (const name of SENSITIVE_HOME_PATHS) {
      const paths = new Set([
        resolve(home, name),
        join(root, name),
        canonical(join(root, name), true)
      ])
      rules.push(`(deny file-read* file-write* ${Array.from(paths, subtree).join(' ')})`)
    }
  }
  if (policy.killSwitchEnabled) {
    rules.push('(deny network-outbound)')
    // A temporary directory can also contain unrelated forwarding agents.
    for (const path of policy.allowedUnixSocketPaths ?? []) {
      validatePath(path)
      // Resolve the parent only. A symlink at the socket name must not authorize its target.
      const socket = join(canonical(dirname(path)), basename(path))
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
  launch?: ShieldLaunch
) {
  if (!launch) {
    return { file, args, env }
  }
  const { policy } = launch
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
