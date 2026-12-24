import { relative, isAbsolute, basename, join } from 'node:path'
import { PROVIDER_ALLOWED_ENV_KEYS } from '../shield-environment-scrubber'
import { TavroShieldBlockedError, type ShieldLaunch } from '../shield-types'
import { hostEnv } from './shield-vm-runtime-probe'
import { containerWorkdir, rewriteVmExecArgs } from './shield-vm-path-map'

function unavailable(reason: string): never {
  throw new TavroShieldBlockedError('SHIELD_VM_UNAVAILABLE', reason)
}

function within(path: string, root: string) {
  const rel = relative(root, path)
  return !isAbsolute(rel) && rel !== '..' && !rel.startsWith('../')
}

export function buildVmExecCommand(
  file: string,
  args: string[],
  launch: ShieldLaunch,
  tty = false,
  env: NodeJS.ProcessEnv = {},
  cwd?: string
) {
  const vm = launch.vm
  if (!vm || !launch.endpoint || !/^tavro-[a-f0-9-]{36}$/.test(vm.name)) {
    return unavailable('缺少极限隔离会话')
  }
  const credentials = (launch.provider ? PROVIDER_ALLOWED_ENV_KEYS[launch.provider] : []).filter(
    (key) => /_(API_KEY|AUTH_TOKEN|BASE_URL)$/.test(key) && env[key] !== undefined
  )
  const convert = (value: string) => {
    const split = value.startsWith('--') ? value.indexOf('=') + 1 : 0
    const path = value.slice(split)
    const prefix = value.slice(0, split)
    for (const [root, target] of [
      [vm.workspace, '/workspace'],
      [vm.profile, '/shield-profile']
    ]) {
      if (!isAbsolute(path) || !path.startsWith(root)) {
        continue
      }
      if (!within(path, root) || (path !== root && !path.startsWith(`${root}/`))) {
        return unavailable('路径超出授权目录')
      }
      return prefix + join(target, relative(root, path))
    }
    if (value.includes('/Users/') || value.includes(vm.workspace) || value.includes(vm.profile)) {
      return unavailable('参数包含未授权的本机路径')
    }
    return value
  }
  const workdir = containerWorkdir(cwd, vm)
  return {
    file: 'docker',
    args: [
      '--host',
      vm.host,
      'exec',
      tty ? '-it' : '-i',
      ...(workdir ? ['-w', workdir] : []),
      ...credentials.flatMap((key) => ['--env', key]),
      '--',
      vm.name,
      basename(file),
      ...rewriteVmExecArgs(args, vm).map(convert)
    ],
    env: { ...hostEnv, ...Object.fromEntries(credentials.map((key) => [key, convert(env[key]!)])) }
  }
}
