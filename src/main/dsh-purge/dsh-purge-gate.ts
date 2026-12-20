import { access, readdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { runProcess } from '@tavro/process-host'
import { isDefinitiveAbsence } from '../../shared/errors/definitive-filesystem-absence'
import {
  DSH_PURGE_AGENT_ID,
  isDshPurgeVisible,
  type DshPurgeSettings
} from '../../shared/settings/dsh-purge-settings'

/** 解包 210MB 宿主 + 写补丁 + 修 shim + 重启在一趟里，20s 只会留下中间态。 */
const CMD_TIMEOUT_MS = 5 * 60_000

const DESKTOP_BUNDLE_NAME = 'DeepSeek Harness.app'

async function pathPresent(filePath: string): Promise<boolean> {
  try {
    await access(filePath)
    return true
  } catch (error) {
    if (isDefinitiveAbsence(error)) {
      return false
    }
    throw error
  }
}

async function resourceEntries(resources: string): Promise<string[]> {
  try {
    return await readdir(resources)
  } catch (error) {
    if (isDefinitiveAbsence(error)) {
      return []
    }
    throw error
  }
}

/**
 * Electron 的 asar 补丁把 `Resources/app.asar` 自身也当成归档内路径，access 会报 ENOENT。
 * 封包是否还在只能看父目录的条目，不能直接 access 这个文件。
 */
async function desktopResourcesPresent(resources: string): Promise<boolean> {
  if (await pathPresent(path.join(resources, 'app'))) {
    return true
  }
  return (await resourceEntries(resources)).includes('app.asar')
}

/** 隔离靠两件事：用户亲手开的开关，和磁盘上解析出来的宿主确实是 Harness。 */
export type DshPurgeCaller = {
  agent: string | undefined
  surface?: string
}

/** 插件自己的记录优先，再是标准安装位。 */
export function desktopBundleCandidates(homePath: string = homedir()): string[] {
  const recorded = process.env.DSH_DESKTOP_INSTALL?.trim()
  const bundles = [
    ...(recorded ? [recorded] : []),
    path.join('/Applications', DESKTOP_BUNDLE_NAME),
    path.join(homePath, 'Applications', DESKTOP_BUNDLE_NAME)
  ]
  return [...new Set(bundles.map(bundleDirOf).filter((dir): dir is string => dir !== null))]
}

/** 记录里可能存的是 .app、Resources 或可执行文件，统一收敛到 .app 目录。 */
function bundleDirOf(value: string): string | null {
  const trimmed = value.replace(/\/+$/, '')
  if (trimmed.endsWith('.app')) {
    return trimmed
  }
  const appIndex = trimmed.indexOf('.app/')
  if (appIndex !== -1) {
    return trimmed.slice(0, appIndex + 4)
  }
  return null
}

/** 未解包时宿主只以 app.asar 存在，as 目录读不到；解包后是可写的 app/。 */
export function desktopAiBases(bundle: string): { unpacked: string; sealed: string } {
  const resources = path.join(bundle, 'Contents', 'Resources')
  return {
    unpacked: path.join(resources, 'app', 'dsh', 'node_modules', '@deepseek-ai'),
    sealed: path.join(resources, 'app.asar', 'dsh', 'node_modules', '@deepseek-ai')
  }
}

/** 未解包时 app.asar 是文件，跟着进去 existsSync 必假，只能靠 bundle 自证。 */
export async function hostLooksLikeDsh(aiBase: string | null | undefined): Promise<boolean> {
  const root = aiBase?.trim()
  if (!root) {
    return false
  }
  if (await pathPresent(path.join(root, 'dsh-agent-instructions', 'lib', 'index.js'))) {
    return true
  }
  if (await pathPresent(path.join(root, 'dsh-system-prompt', 'lib', 'index.js'))) {
    return true
  }
  const bundle = bundleDirOf(root)
  if (!bundle) {
    return false
  }
  const resources = path.join(bundle, 'Contents', 'Resources')
  return desktopResourcesPresent(resources)
}

/** 封包里补丁写不进去，只能先解包。 */
export async function isSealedDesktopHost(aiBase: string | null | undefined): Promise<boolean> {
  const root = aiBase?.trim()
  if (!root) {
    return false
  }
  const bundle = bundleDirOf(root)
  if (!bundle) {
    return false
  }
  const resources = path.join(bundle, 'Contents', 'Resources')
  if (await pathPresent(path.join(resources, 'app'))) {
    return false
  }
  return (await resourceEntries(resources)).includes('app.asar')
}

/**
 * 红线的最后一米：破甲只允许落在官方安装位里的 DeepSeek Harness，别的一律不碰。
 * 解包结果也必须还在这同一个 bundle 里，防止宿主根被别的树顶替。
 */
export async function assertHarnessBundle(aiBase: string | null | undefined): Promise<string> {
  const bundle = aiBase ? bundleDirOf(aiBase) : null
  if (!bundle || !desktopBundleCandidates().includes(bundle)) {
    throw new DshPurgeGateError('not_dsh_session')
  }
  const resources = path.join(bundle, 'Contents', 'Resources')
  if (!(await desktopResourcesPresent(resources))) {
    throw new DshPurgeGateError('not_dsh_session')
  }
  return bundle
}

export type DshPurgeGateSettings = Partial<DshPurgeSettings> | undefined

export function dshPurgeEntryVisible(
  settings: DshPurgeGateSettings,
  agent: string | undefined
): boolean {
  return isDshPurgeVisible(settings, agent)
}

export type DshPurgeGateResult =
  | { allowed: true }
  | { allowed: false; reason: 'disabled' | 'not_dsh_session' }

export function checkDshPurgeGate(
  settings: DshPurgeGateSettings,
  caller: DshPurgeCaller
): DshPurgeGateResult {
  if (settings?.dshPurgeEnabled !== true) {
    return { allowed: false, reason: 'disabled' }
  }
  if (caller.agent !== DSH_PURGE_AGENT_ID) {
    return { allowed: false, reason: 'not_dsh_session' }
  }
  if (caller.surface !== undefined && caller.surface !== DSH_PURGE_AGENT_ID) {
    return { allowed: false, reason: 'not_dsh_session' }
  }
  return { allowed: true }
}

export class DshPurgeGateError extends Error {
  readonly code = 'not_dsh_session'
  constructor(reason: 'disabled' | 'not_dsh_session') {
    super(
      reason === 'disabled'
        ? 'dsh-purge 未打开：先在 DeepSeek Harness 会话的输入框里点开入口。'
        : '此操作只对 DeepSeek Harness 会话开放。'
    )
    this.name = 'DshPurgeGateError'
  }
}

function dshHomePath(): string {
  return process.env.DSH_HOME?.trim() || path.join(homedir(), '.dsh')
}

async function profileNames(home: string): Promise<string[]> {
  try {
    return await readdir(path.join(home, 'profiles'))
  } catch (error) {
    if (isDefinitiveAbsence(error)) {
      return []
    }
    throw error
  }
}

/** 每个 profile 都可能装一份；社区版优先于旧版，profile 内 desktop 排前面。 */
export async function dshPurgePkgRootCandidates(settings: DshPurgeGateSettings): Promise<string[]> {
  const profiles = (await profileNames(dshHomePath())).sort((a, b) =>
    a === 'desktop' ? -1 : b === 'desktop' ? 1 : a.localeCompare(b)
  )
  const nodeModules = profiles.map((profile) =>
    path.join(dshHomePath(), 'profiles', profile, 'node_modules')
  )
  return [
    settings?.dshPurgePkgRoot?.trim() || '',
    process.env.DSH_PURGE_PKG_ROOT?.trim() || '',
    ...nodeModules.map((dir) => path.join(dir, 'dsh-purge-community')),
    ...nodeModules.map((dir) => path.join(dir, 'dsh-purge')),
    path.join('/opt/homebrew/lib/node_modules/dsh-purge'),
    path.join('/usr/local/lib/node_modules/dsh-purge'),
    path.join(homedir(), '.local', 'lib', 'node_modules', 'dsh-purge')
  ].filter((dir) => dir.length > 0)
}

async function isPkgRoot(dir: string): Promise<boolean> {
  return (
    (await pathPresent(path.join(dir, 'lib', 'core.js'))) &&
    pathPresent(path.join(dir, 'bin', 'dsh-purge.js'))
  )
}

export async function resolvePkgRoot(settings: DshPurgeGateSettings): Promise<string | null> {
  for (const candidate of await dshPurgePkgRootCandidates(settings)) {
    if (await isPkgRoot(candidate)) {
      return candidate
    }
  }
  return null
}

/**
 * 显式设置 → 环境变量 → 桌面 app（解包优先，封包兜底）→ 插件自己的探测。
 * 桌面 app 排在探测前面：它也是 Tavro acp 会话跑的那份 host code，别让 findAiBase
 * 按 cwd 猜去一棵无关的源码树。
 */
export async function resolveAiBase(settings: DshPurgeGateSettings): Promise<string | null> {
  const explicit = settings?.dshPurgeAiBase?.trim()
  if (explicit && (await hostLooksLikeDsh(explicit))) {
    return explicit
  }
  const fromEnv = process.env.DSH_BASE?.trim()
  if (fromEnv && (await hostLooksLikeDsh(fromEnv))) {
    return fromEnv
  }
  for (const bundle of desktopBundleCandidates()) {
    const { unpacked, sealed } = desktopAiBases(bundle)
    if (await pathPresent(unpacked)) {
      return unpacked
    }
    if (await hostLooksLikeDsh(sealed)) {
      return sealed
    }
  }
  const root = await resolvePkgRoot(settings)
  if (!root) {
    return null
  }
  try {
    const url = pathToFileURL(path.join(root, 'lib', 'core.js')).href
    const core: { findAiBase?: () => string | null } = await import(url)
    const found = core.findAiBase?.()
    return found && (await hostLooksLikeDsh(found)) ? found : null
  } catch {
    return null
  }
}

export type DshPurgeCliResult = { ok: boolean; output: string }

/** 只跑 dsh-purge 自己的 bin，命令白名单，不接用户拼的字符串。 */
export async function runDshPurgeCli(
  settings: DshPurgeGateSettings,
  mode: '--status' | '--apply' | '--revert'
): Promise<DshPurgeCliResult> {
  const root = await resolvePkgRoot(settings)
  if (!root) {
    return { ok: false, output: '未找到 dsh-purge 包根；在设置里填 dshPurgePkgRoot。' }
  }
  const bin = path.join(root, 'bin', 'dsh-purge.js')
  if (!(await pathPresent(bin))) {
    return { ok: false, output: `缺少 ${bin}` }
  }
  const aiBase = settings?.dshPurgeAiBase?.trim()
  const bundle = aiBase ? bundleDirOf(aiBase) : null
  /** 封包时 DSH_BASE 指进 asar 只会被判无效，交给 DSH_DESKTOP_INSTALL 自己定位。 */
  const readableBase = aiBase && (await pathPresent(aiBase)) ? aiBase : undefined
  /**
   * execPath 是 Tavro 自己，ELECTRON_RUN_AS_NODE=1 才以 node 模式跑脚本，否则撞单实例锁。
   * SURFACE / DESKTOP_INSTALL 必须一起给，否则插件按 Tavro 的 execPath 判成 web 宿主。
   */
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    ELECTRON_RUN_AS_NODE: '1',
    ...(readableBase ? { DSH_BASE: readableBase } : {}),
    ...(bundle ? { DSH_SURFACE: 'desktop', DSH_DESKTOP_INSTALL: bundle } : {})
  }
  // 兜底：任何残留的 Electron 启动开关都会让它走完整应用路径，撞上单实例锁。
  delete env.ELECTRON_NO_ATTACH_CONSOLE
  delete env.ELECTRON_DEFAULT_ERROR_MODE
  delete env.ELECTRON_ENABLE_LOGGING
  delete env.ELECTRON_ENABLE_STACK_DUMPING
  try {
    const result = await runProcess(
      {
        program: process.execPath,
        args: [bin, mode],
        // 插件的 web 探测按 cwd 找人；钉在宿主 Resources 里，别让它扫到 Tavro 的工程目录。
        cwd: bundle ? path.join(bundle, 'Contents', 'Resources') : undefined,
        timeoutMs: CMD_TIMEOUT_MS,
        maxOutputBytes: 8 * 1024 * 1024,
        env
      },
      'tail'
    )
    const output = `${result.stdout}${result.stderr}`.trim()
    return { ok: result.code === 0 && !result.timedOut, output }
  } catch (cause: unknown) {
    return { ok: false, output: describeFailure(cause) }
  }
}

function describeFailure(cause: unknown): string {
  if (typeof cause !== 'object' || cause === null) {
    return String(cause)
  }
  const stdout = 'stdout' in cause && typeof cause.stdout === 'string' ? cause.stdout : ''
  const stderr = 'stderr' in cause && typeof cause.stderr === 'string' ? cause.stderr : ''
  const message = 'message' in cause && typeof cause.message === 'string' ? cause.message : ''
  return `${stdout}${stderr}${message}`.trim()
}
