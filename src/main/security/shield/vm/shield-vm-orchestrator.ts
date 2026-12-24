import { randomUUID } from 'node:crypto'
import { realpath, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { relative, isAbsolute, basename, join } from 'node:path'
import type { ShieldVmRuntimeStatus } from '../../../../shared/security/shield-types'
import { ensureVmIdentity } from './shield-vm-identity'
import { syncShieldVmCredentials } from './shield-vm-credential-sync'
import { agentProbe, withSidecar } from './shield-vm-net-sidecar'
import { TavroShieldBlockedError, type ShieldLaunch } from '../shield-types'
import { normalizeShieldTimezone, PROVIDER_ALLOWED_ENV_KEYS } from '../shield-environment-scrubber'
import { SENSITIVE_HOME_PATHS, PERSONAL_PRIVACY_HOME_PATHS } from '../shield-policy'
import {
  hostEnv,
  dockerHost,
  execute,
  image,
  probeShieldVmRuntime,
  bootstrapShieldVm
} from './shield-vm-runtime-probe'

export const getShieldVmDiagnostics = probeShieldVmRuntime
export function unavailable(reason: string): never {
  throw new TavroShieldBlockedError('SHIELD_VM_UNAVAILABLE', reason)
}

export type EnsureShieldVmReadyDeps = {
  probe?: () => Promise<ShieldVmRuntimeStatus>
  bootstrap?: () => Promise<ShieldVmRuntimeStatus>
  onProgress?: (message: string) => void
  onSettled?: (error?: string) => void
}

let inflightEnsure: Promise<string> | null = null
let inflightProgress: ((message: string) => void) | undefined
let inflightSettled: ((error?: string) => void) | undefined

export function ensureShieldVmReady(deps: EnsureShieldVmReadyDeps = {}): Promise<string> {
  if (inflightEnsure) {
    if (deps.onProgress) {
      inflightProgress = deps.onProgress
    }
    if (deps.onSettled) {
      inflightSettled = deps.onSettled
    }
    return inflightEnsure
  }
  inflightProgress = deps.onProgress
  inflightSettled = deps.onSettled
  const report = (message: string) => {
    inflightProgress?.(message)
  }
  const task = resolveReadyHost(deps, report)
    .then(
      (host) => {
        inflightSettled?.()
        return host
      },
      (cause: unknown) => {
        inflightSettled?.(cause instanceof Error ? cause.message : String(cause))
        throw cause
      }
    )
    .finally(() => {
      if (inflightEnsure === task) {
        inflightEnsure = null
        inflightProgress = undefined
        inflightSettled = undefined
      }
    })
  inflightEnsure = task
  return task
}

export function resetShieldVmReadyForTests(): void {
  inflightEnsure = null
  inflightProgress = undefined
  inflightSettled = undefined
}

async function resolveReadyHost(
  deps: EnsureShieldVmReadyDeps,
  report: (message: string) => void
): Promise<string> {
  const probe = deps.probe ?? probeShieldVmRuntime
  const bootstrap = deps.bootstrap ?? bootstrapShieldVm
  let status = await probe()
  // A running engine with a missing or stale image would leave the agent
  // without claude/codex/agy inside, so rebuild once and re-check.
  if (status.state === 'running' && !status.available && status.vmName) {
    report('检测到隔离运行环境需要更新，正在自动更新，请稍候…')
    try {
      await bootstrap()
    } catch (cause) {
      unavailable(
        cause instanceof Error && cause.message
          ? cause.message
          : '自动更新隔离运行环境失败，请稍候点击重试。'
      )
    }
    status = await probe()
  }
  if (!status.available || !status.vmName) {
    return unavailable(status.installHint || '完全隔离运行环境尚未准备就绪，请点击重试。')
  }
  return dockerHost(status.vmName, status.backend)
}

function within(path: string, root: string) {
  const rel = relative(root, path)
  return !isAbsolute(rel) && rel !== '..' && !rel.startsWith('../')
}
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
  const identity = await ensureVmIdentity(account).catch(() => unavailable('无法验证账号设备信息'))
  const env = {
    HOME: '/shield-profile',
    CODEX_HOME: '/shield-profile',
    CLAUDE_CONFIG_DIR: '/shield-profile',
    ANTIGRAVITY_HOME: '/shield-profile',
    DSH_HOME: '/shield-profile',
    GROK_HOME: '/shield-profile',
    XDG_CONFIG_HOME: '/shield-profile',
    XDG_DATA_HOME: '/shield-profile',
    XDG_CACHE_HOME: '/shield-profile',
    LANG: 'en_US.UTF-8',
    LC_ALL: 'en_US.UTF-8',
    TZ: timezone
  }
  const args = [
    'run',
    '--pull=never',
    '--rm',
    '-i',
    '--name',
    name,
    `--network=container:${name}-net`,
    '--read-only',
    '--cap-drop=ALL',
    '--security-opt=no-new-privileges',
    '--user',
    rootless ? '0:0' : `${owner.uid}:${owner.gid}`,

    '--tmpfs',
    '/tmp:rw,nosuid,nodev',
    '--mount',
    `type=bind,src=${workspace},dst=/workspace,bind-recursive=disabled`,
    '--mount',
    `type=bind,src=${account},dst=/shield-profile,bind-recursive=disabled`,
    ...[
      '/etc/machine-id',
      '/var/lib/dbus/machine-id',
      '/shield-profile/machine-id',
      '/shield-profile/vm-identity.json'
    ].flatMap((dst) => [
      '--mount',
      `type=bind,src=${account}/${basename(dst)},dst=${dst},readonly`
    ]),
    '--workdir',
    '/workspace',
    ...Object.entries(env).flatMap(([k, v]) => ['--env', `${k}=${v}`]),
    '--entrypoint',
    'node',
    image,
    '-e',
    agentProbe,
    identity.hostname
  ]
  return { args, workspace, hostname: identity.hostname }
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
  const { args, workspace, hostname } = await buildVmRunArgs(
    launch.policy.allowedWorkspacePaths,
    profile,
    launch.timezone,
    name,
    security.includes('name=rootless')
  )
  // The isolated HOME starts empty; bring only the active account's login across so the agent
  // inside sees the same signed-in state as the host instead of reporting "not signed in".
  if (launch.provider) {
    await syncShieldVmCredentials(
      launch.provider,
      profile,
      launch.credentialHome ? { sourceHome: launch.credentialHome } : undefined
    ).catch(() => undefined)
  }
  return withSidecar(host, name, hostname, launch.endpoint, args, () =>
    run({ ...launch, vm: { host, name, workspace, profile } })
  )
}
import {
  containerWorkdir,
  mapHostPathToShieldContainer,
  rewriteVmExecArgs
} from './shield-vm-path-map'
export { mapHostPathToShieldContainer }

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
