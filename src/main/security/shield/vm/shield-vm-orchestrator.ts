import { spawnProcess } from '@tavro/process-host'
import { nativeExecutableResolver } from '@tavro/process-host/native-executable-resolution'
import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { realpath, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { isAbsolute, basename, join } from 'node:path'
import { once } from 'node:events'
import { attachProxy, guestBridge } from './shield-vm-proxy'
import { TavroShieldBlockedError, type ShieldLaunch } from '../shield-types'
import { normalizeShieldTimezone, PROVIDER_ALLOWED_ENV_KEYS } from '../shield-environment-scrubber'
import { SENSITIVE_HOME_PATHS, PERSONAL_PRIVACY_HOME_PATHS } from '../shield-policy'
import {
  hostEnv,
  dockerHost,
  execute,
  image,
  probeShieldVmRuntime
} from './shield-vm-runtime-probe'

export const getShieldVmDiagnostics = probeShieldVmRuntime
export function unavailable(reason: string): never {
  throw new TavroShieldBlockedError('SHIELD_VM_UNAVAILABLE', reason)
}
export async function ensureShieldVmReady() {
  const status = await probeShieldVmRuntime()
  if (!status.available || !status.vmName) {
    return unavailable(status.installHint)
  }
  return dockerHost(status.vmName, status.backend)
}

const proxy = 'http://127.0.0.1:8123'
export async function buildVmRunArgs(
  paths: readonly string[],
  profile: string,
  timezone: string,
  name: string,
  rootless = false
) {
  if (
    normalizeShieldTimezone(timezone) !== timezone ||
    paths.length !== 1 ||
    !isAbsolute(paths[0]) ||
    !isAbsolute(profile)
  ) {
    return unavailable('需要一个明确授权的工作区和账号目录')
  }
  const [workspace, account, home] = await Promise.all(
    [paths[0], profile, homedir()].map((path) => realpath(path))
  ).catch(() => unavailable('无法解析工作区或账号目录'))
  const owner = await stat(account).catch(() => unavailable('无法读取账号目录'))
  const within = (a: string, b: string) => a === b || a.startsWith(`${b}/`)
  const blocked = [
    '/Applications',
    '/System',
    '/Library',
    '/private',
    '/etc',
    '/var',
    '/usr',
    ...['Library', 'Applications', ...PERSONAL_PRIVACY_HOME_PATHS, ...SENSITIVE_HOME_PATHS].map(
      (p) => join(home, p)
    )
  ]
  if (
    workspace === '/' ||
    within(home, workspace) ||
    within(account, workspace) ||
    within(workspace, account) ||
    account !== profile ||
    blocked.some((p) => within(workspace, p)) ||
    within(home, account) ||
    blocked.some((p) => p !== join(home, 'Library') && within(account, p)) ||
    account === join(home, 'Library') ||
    account === '/' ||
    [workspace, account].some((p) => /[,"\r\n]/.test(p)) ||
    !(await stat(workspace)).isDirectory() ||
    !owner.isDirectory()
  ) {
    return unavailable('工作区或账号目录不符合极限隔离要求')
  }
  const env = {
    HOME: '/profile',
    CODEX_HOME: '/profile',
    CLAUDE_CONFIG_DIR: '/profile',
    ANTIGRAVITY_HOME: '/profile',
    DSH_HOME: '/profile',
    LANG: 'en_US.UTF-8',
    LC_ALL: 'en_US.UTF-8',
    TZ: timezone,
    HTTP_PROXY: proxy,
    HTTPS_PROXY: proxy,
    http_proxy: proxy,
    https_proxy: proxy,
    ALL_PROXY: proxy,
    NODE_USE_ENV_PROXY: '1'
  }
  return [
    'run',
    '--pull=never',
    '--rm',
    '-i',
    '--name',
    name,
    '--network=none',
    '--read-only',
    '--cap-drop=ALL',
    '--security-opt=no-new-privileges',
    '--user',
    rootless ? '0:0' : `${owner.uid}:${owner.gid}`,
    '--hostname',
    'dev-sandbox',
    '--tmpfs',
    '/tmp:rw,nosuid,nodev',
    '--mount',
    `type=bind,src=${workspace},dst=/workspace,bind-recursive=disabled`,
    '--mount',
    `type=bind,src=${account},dst=/profile,bind-recursive=disabled`,
    '--workdir',
    '/workspace',
    ...Object.entries(env).flatMap(([k, v]) => ['--env', `${k}=${v}`]),
    '--entrypoint',
    'node',
    image,
    '-e',
    guestBridge,
    new URL(proxy).port
  ]
}

export async function stopShieldVm(child: ChildProcessWithoutNullStreams) {
  if (child.exitCode !== null || child.signalCode !== null || !child.pid) {
    return
  }
  const closed = once(child, 'close')
  const timer = setTimeout(() => child.kill('SIGKILL'), 3000)
  child.stdin.end()
  try {
    await closed
  } finally {
    clearTimeout(timer)
  }
}
export async function withShieldVm<T>(
  host: string,
  profile: string,
  launch: ShieldLaunch,
  run: (launch: ShieldLaunch) => Promise<T>
) {
  const name = `tavro-${randomUUID()}`
  if (!launch.endpoint || !launch.timezone) {
    return unavailable('缺少受管代理或出口时区')
  }
  const security = await execute('docker', [
    '--host',
    host,
    'info',
    '--format',
    '{{json .SecurityOptions}}'
  ]).catch(() => unavailable('无法确认本地 Docker 引擎状态'))
  const args = await buildVmRunArgs(
    launch.policy.allowedWorkspacePaths,
    profile,
    launch.timezone,
    name,
    security.includes('name=rootless')
  )
  const selection = await nativeExecutableResolver.resolveAsync('docker', hostEnv)
  const child = spawnProcess(
    { program: 'docker', args: ['--host', host, ...args], env: hostEnv, stdio: 'pipe' },
    selection
  )
  try {
    await attachProxy(child, Number(new URL(launch.endpoint).port)).catch((err) =>
      unavailable(err.message)
    )
    return await run({
      ...launch,
      vm: { host, name, workspace: launch.policy.allowedWorkspacePaths[0], profile }
    })
  } finally {
    await stopShieldVm(child)
  }
}
export function buildVmExecCommand(
  file: string,
  args: string[],
  launch: ShieldLaunch,
  tty = false,
  env: NodeJS.ProcessEnv = {}
) {
  const vm = launch.vm
  if (!vm || !launch.endpoint || !/^tavro-[a-f0-9-]{36}$/.test(vm.name)) {
    return unavailable('缺少极限隔离会话')
  }
  const credentials = (launch.provider ? PROVIDER_ALLOWED_ENV_KEYS[launch.provider] : []).filter(
    (key) => /_(API_KEY|AUTH_TOKEN|BASE_URL)$/.test(key) && env[key] !== undefined
  )
  const convert = (v: string) =>
    v.replaceAll(vm.workspace, '/workspace').replaceAll(vm.profile, '/profile')
  return {
    file: 'docker',
    args: [
      '--host',
      vm.host,
      'exec',
      tty ? '-it' : '-i',
      ...credentials.flatMap((key) => ['--env', key]),
      '--',
      vm.name,
      basename(file),
      ...args.map(convert)
    ],
    env: { ...hostEnv, ...Object.fromEntries(credentials.map((key) => [key, env[key]])) }
  }
}
