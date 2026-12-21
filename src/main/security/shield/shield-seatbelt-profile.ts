import { homedir } from 'node:os'
import { isAbsolute, join, resolve } from 'node:path'
import { SENSITIVE_HOME_PATHS, shieldEnvironment } from './shield-policy'
import { TavroShieldBlockedError, type ShieldLaunch, type ShieldPolicy } from './shield-types'

function subtree(path: string) {
  if (!isAbsolute(path) || path.includes('\0')) {
    throw new Error('Invalid Shield path')
  }
  return `(subpath ${JSON.stringify(resolve(path))})`
}
export function seatbeltProfile(policy: ShieldPolicy, home = homedir()) {
  const rules = ['(version 1)', '(allow default)']
  if (policy.tier !== 'standard') {
    const writable = [...policy.allowedWorkspacePaths, '/private/tmp'].map(subtree)
    rules.push('(deny file-write*)', `(allow file-write* (subpath "/dev") ${writable.join(' ')})`)
    for (const name of SENSITIVE_HOME_PATHS) {
      rules.push(`(deny file-read* file-write* ${subtree(join(home, name))})`)
    }
  }
  if (policy.killSwitchEnabled) {
    rules.push('(deny network-outbound)', '(allow network-outbound (remote unix-socket))')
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
