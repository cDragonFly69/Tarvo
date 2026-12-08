import { chmod } from 'node:fs/promises'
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

type DshPurgeCore = {
  resolveOfficialAiBase(
    aiBase: string | null,
    options: { forApply?: boolean }
  ): Promise<{ aiBase: string | null }>
  backupAll(aiBase: string): Promise<void>
  applyPatches(
    aiBase: string,
    patches: readonly unknown[],
    options?: { preserveClientBundles?: boolean; forApply?: boolean }
  ): Promise<PatchRow[]>
  revertAll(aiBase: string): Promise<{ reverted?: string[]; errors?: unknown[] }>
  restartSealedDesktopIfNeeded(input?: Record<string, never>): { needed: boolean }
  hostCleanMarkersPresent(aiBase: string): boolean
  ALL_PATCHES: readonly unknown[]
}

async function importCore(pkgRoot: string): Promise<DshPurgeCore> {
  const url = pathToFileURL(path.join(pkgRoot, 'lib', 'core.js')).href
  const loaded: DshPurgeCore = await import(url)
  return loaded
}

/** 插件按 process.env.DSH_DESKTOP_INSTALL 找 bundle；给完就还回去，别污染主进程环境。 */
async function withDesktopInstall<T>(bundle: string, run: () => Promise<T>): Promise<T> {
  const previous = process.env.DSH_DESKTOP_INSTALL
  process.env.DSH_DESKTOP_INSTALL = bundle
  try {
    return await run()
  } finally {
    if (previous === undefined) {
      delete process.env.DSH_DESKTOP_INSTALL
    } else {
      process.env.DSH_DESKTOP_INSTALL = previous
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
  return withDesktopInstall(bundle, async () => {
    const opened = await core.resolveOfficialAiBase(null, { forApply: true })
    const aiBase = opened.aiBase
    if (!aiBase) {
      return { ok: false, output: '解包后仍拿不到宿主根，未写入任何补丁。' }
    }
    // 解包结果必须还落在同一个 bundle，否则说明定位被别的树顶替了。
    await assertHarnessBundle(aiBase)
    const launcherRestoredEarly = await restoreLauncherMode(bundle)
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
    const ok = blocking === 0 && launcherRestored
    return {
      ok,
      output: [
        `target: ${aiBase}`,
        countByStatus(report),
        `markersWritten: ${core.hostCleanMarkersPresent(aiBase)}`,
        `launcherExecutable: ${launcherRestored}`,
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
  return withDesktopInstall(bundle, async () => {
    const result = await core.revertAll(aiBase)
    const reverted = result.reverted?.length ?? 0
    const failed = result.errors?.length ?? 0
    return {
      ok: failed === 0,
      output: [`target: ${aiBase}`, `reverted=${reverted}`, `failed=${failed}`].join('\n')
    }
  })
}
