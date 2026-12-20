import { access, chmod, readdir } from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { isDefinitiveAbsence } from '../../shared/errors/definitive-filesystem-absence'
import { assertHarnessBundle } from './dsh-purge-gate'

/**
 * 单宿主 apply / revert。
 *
 * 插件的 --apply 会遍历 enumeratePatchAiBases() 的每个 @deepseek-ai 根逐个打补丁：
 * 本机上它同时命中桌面宿主和另一份 web 宿主。破甲只允许作用在 DeepSeek Harness 上，
 * 所以这里不走多宿主入口，而是调插件导出的单宿主接口，只碰这一个 bundle。
 */
type PatchRow = { status: string }

type AsarIdentity = { size: number; mtimeMs: number }

type SealedHandoff = {
  asar?: string
  archive?: AsarIdentity | null
}

type DshPurgeCore = {
  resolveOfficialAiBase(
    aiBase: string | null,
    options: { forApply?: boolean }
  ): Promise<{ aiBase: string | null; handoff?: SealedHandoff | null; extracted?: boolean }>
  writeUnpackedAsarStamp(identity: AsarIdentity): void
  scheduleSealedDesktopRestart(
    handoff: SealedHandoff
  ): { renamed?: boolean; pending?: boolean } | undefined
  backupAll(aiBase: string): Promise<void>
  applyPatches(
    aiBase: string,
    patches: readonly unknown[],
    options?: { preserveClientBundles?: boolean; forApply?: boolean }
  ): Promise<PatchRow[]>
  revertAll(aiBase: string): Promise<{ reverted?: string[]; errors?: unknown[] }>
  hostCleanMarkersPresent(aiBase: string): boolean
  ALL_PATCHES: readonly unknown[]
}

async function importCore(pkgRoot: string): Promise<DshPurgeCore> {
  const url = pathToFileURL(path.join(pkgRoot, 'lib', 'core.js')).href
  const loaded: DshPurgeCore = await import(url)
  return loaded
}

async function pathExists(target: string): Promise<boolean> {
  try {
    await access(target)
    return true
  } catch (error) {
    if (isDefinitiveAbsence(error)) {
      return false
    }
    throw error
  }
}

/**
 * 宿主已经解开且归档已挪走时不能交给插件再探测：Tavro 主进程的 process.resourcesPath
 * 指向 Tavro 自己的 app.asar，插件在找不到 Harness 归档时会回退去解 Tavro，必然报错。
 */
async function isAlreadyUnpacked(bundle: string, aiBase: string): Promise<boolean> {
  if (!(await pathExists(aiBase))) {
    return false
  }
  try {
    return !(await readdir(path.join(bundle, 'Contents', 'Resources'))).includes('app.asar')
  } catch (error) {
    if (isDefinitiveAbsence(error)) {
      return false
    }
    throw error
  }
}

/**
 * 插件看 DSH_SURFACE 判断走桌面还是 web；在 Tavro 主进程里 execPath/resourcesPath 都是 Tavro 自己的，
 * 不显式给桌面面，resolveOfficialAiBase 会直接返回空宿主根。两个变量一起给，给完还原。
 */
async function withDesktopHostEnv<T>(bundle: string, run: () => Promise<T>): Promise<T> {
  const previousInstall = process.env.DSH_DESKTOP_INSTALL
  const previousSurface = process.env.DSH_SURFACE
  process.env.DSH_DESKTOP_INSTALL = bundle
  process.env.DSH_SURFACE = 'desktop'
  try {
    return await run()
  } finally {
    if (previousInstall === undefined) {
      delete process.env.DSH_DESKTOP_INSTALL
    } else {
      process.env.DSH_DESKTOP_INSTALL = previousInstall
    }
    if (previousSurface === undefined) {
      delete process.env.DSH_SURFACE
    } else {
      process.env.DSH_SURFACE = previousSurface
    }
  }
}

/**
 * 插件解包后会重写 runtime/cli/bin/dsh，但原子写不带模式位，重写完整条 CLI 变成 644。
 * Tavro 就是 spawn 这个 shim 的，丢了 +x 直接 EACCES —— 屏幕上报的是「无法启动聊天」。
 */
async function restoreLauncherMode(bundle: string): Promise<boolean> {
  const launcher = path.join(bundle, 'Contents', 'Resources', 'runtime', 'cli', 'bin', 'dsh')
  try {
    await chmod(launcher, 0o755)
    return true
  } catch (error) {
    return isDefinitiveAbsence(error)
  }
}

function countByStatus(report: readonly PatchRow[]): string {
  const counts = new Map<string, number>()
  for (const row of report) {
    counts.set(row.status, (counts.get(row.status) ?? 0) + 1)
  }
  return [...counts.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([status, count]) => `${status}=${count}`)
    .join(' ')
}

export async function applyDshPurgeToHarness(
  bundle: string,
  pkgRoot: string
): Promise<{ ok: true; output: string } | { ok: false; output: string }> {
  await assertHarnessBundle(
    path.join(bundle, 'Contents', 'Resources', 'app', 'dsh', 'node_modules', '@deepseek-ai')
  )
  const core = await importCore(pkgRoot)
  return withDesktopHostEnv(bundle, async () => {
    const unpackedAiBase = path.join(
      bundle,
      'Contents',
      'Resources',
      'app',
      'dsh',
      'node_modules',
      '@deepseek-ai'
    )
    // 封包时插件自己解包；已解开（asar 已挪走）时直接用这个根，不让插件拿 Tavro 的 resourcesPath 回退。
    const opened = (await isAlreadyUnpacked(bundle, unpackedAiBase))
      ? { aiBase: unpackedAiBase, handoff: null, extracted: false }
      : await core.resolveOfficialAiBase(unpackedAiBase, { forApply: true })
    const aiBase = opened.aiBase
    if (!aiBase) {
      return { ok: false, output: '解包后仍拿不到宿主根，未写入任何补丁。' }
    }
    // 解包结果必须还落在同一个 bundle，否则说明定位被别的树顶替了。
    await assertHarnessBundle(aiBase)
    const launcherRestoredEarly = await restoreLauncherMode(bundle)
    if (opened.extracted && opened.handoff?.archive) {
      core.writeUnpackedAsarStamp(opened.handoff.archive)
    }
    await core.backupAll(aiBase)
    const report = await core.applyPatches(aiBase, core.ALL_PATCHES, {
      preserveClientBundles: false,
      forApply: true
    })
    const launcherRestored = (await restoreLauncherMode(bundle)) && launcherRestoredEarly
    const blocking = report.filter(
      (row) => row.status === 'failed' || row.status === 'pattern_not_found'
    ).length
    /**
     * 不以 hostCleanMarkersPresent 判定成败：它只认 dsh-system-prompt 里一处旧文案，
     * 宿主升版后那处文案消失，这个启发式就会假阴性，而补丁其实已经齐了。
     */
    const patchesWritten = blocking === 0 && launcherRestored
    // 封包还在时 Electron 与 CLI 仍先读 app.asar；补丁写进 resources/app 后必须把归档挪开才对下一次启动生效。
    const swapped =
      patchesWritten && opened.handoff?.asar
        ? core.scheduleSealedDesktopRestart(opened.handoff)
        : undefined
    const asarMoved = opened.handoff?.asar
      ? swapped?.renamed === true || swapped?.pending === true
      : true
    const ok = patchesWritten && asarMoved
    return {
      ok,
      output: [
        `target: ${aiBase}`,
        countByStatus(report),
        `markersWritten: ${core.hostCleanMarkersPresent(aiBase)}`,
        `launcherExecutable: ${launcherRestored}`,
        `asarMoved: ${asarMoved}${swapped?.pending === true ? ' (pending)' : ''}`,
        ok
          ? '补丁已写入；下次 spawn 生效（Tavro 重开会话即可）。'
          : '有补丁没写进去，宿主状态未确认。'
      ].join('\n')
    }
  })
}

export async function revertDshPurgeOnHarness(
  bundle: string,
  pkgRoot: string
): Promise<{ ok: true; output: string } | { ok: false; output: string }> {
  const aiBase = path.join(
    bundle,
    'Contents',
    'Resources',
    'app',
    'dsh',
    'node_modules',
    '@deepseek-ai'
  )
  await assertHarnessBundle(aiBase)
  const core = await importCore(pkgRoot)
  return withDesktopHostEnv(bundle, async () => {
    const result = await core.revertAll(aiBase)
    const reverted = result.reverted?.length ?? 0
    const failed = result.errors?.length ?? 0
    return {
      ok: failed === 0,
      output: [`target: ${aiBase}`, `reverted=${reverted}`, `failed=${failed}`].join('\n')
    }
  })
}
