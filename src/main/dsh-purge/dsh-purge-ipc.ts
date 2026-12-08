import { ipcMain, type IpcMainInvokeEvent } from 'electron'
import { isTrustedUIRenderer } from '../ipc/ui'
import type { Store } from '../persistence/loading-store/store'
import type { GlobalSettings } from '../../shared/settings/global-settings-types'
import { DSH_PURGE_AGENT_ID } from '../../shared/settings/dsh-purge-settings'
import {
  assertHarnessBundle,
  checkDshPurgeGate,
  resolveAiBase,
  resolvePkgRoot,
  runDshPurgeCli
} from './dsh-purge-gate'
import { applyDshPurgeToHarness, revertDshPurgeOnHarness } from './dsh-purge-host-apply'
import {
  provisionDshPurge,
  readProvisionState,
  type DshPurgeProvisionState
} from './dsh-purge-provision'

function assertTrustedWindow(event: IpcMainInvokeEvent): void {
  if (!isTrustedUIRenderer(event.sender) || event.senderFrame !== event.sender.mainFrame) {
    throw new Error('dsh-purge 只从主窗口调用。')
  }
}

export type DshPurgeResult =
  | { ok: true; output: string }
  | { ok: false; code: 'disabled' | 'not_dsh_session' | 'cli_failed'; message: string }

export type DshPurgeStateResult = DshPurgeProvisionState | { code: 'disabled'; message: string }

type GateOpen = { allowed: true; aiBase: string; bundle: string; pkgRoot: string }
type GateClosed = {
  allowed: false
  code: 'disabled' | 'not_dsh_session' | 'cli_failed'
  message: string
}

/**
 * 渲染层不传身份：它可以撒谎。主进程自己看三件事——
 *  1. 用户有没有打开开关（settings.dshPurgeEnabled）；
 *  2. 磁盘上解析出来的宿主是不是 DeepSeek Harness（assertHarnessBundle）；
 *  3. 破甲只落在官方安装位里的那一个 bundle，别的 @deepseek-ai 树一概不碰。
 */
async function gate(settings: GlobalSettings): Promise<GateOpen | GateClosed> {
  if (!checkDshPurgeGate(settings, { agent: DSH_PURGE_AGENT_ID }).allowed) {
    return { allowed: false, code: 'disabled', message: '未打开。' }
  }
  const aiBase = await resolveAiBase(settings)
  let bundle: string
  try {
    bundle = await assertHarnessBundle(aiBase)
  } catch {
    return { allowed: false, code: 'not_dsh_session', message: '宿主不是 DeepSeek Harness。' }
  }
  const pkgRoot = await resolvePkgRoot(settings)
  if (!pkgRoot) {
    return { allowed: false, code: 'cli_failed', message: '未找到 dsh-purge 包根。' }
  }
  return { allowed: true, aiBase: aiBase ?? '', bundle, pkgRoot }
}

async function run(store: Store, action: 'status' | 'apply' | 'revert'): Promise<DshPurgeResult> {
  const settings = store.getSettings()
  const verdict = await gate(settings)
  if (!verdict.allowed) {
    return { ok: false, code: verdict.code, message: verdict.message }
  }
  if (action === 'status') {
    // 只读：插件自己解析宿主，读不到也不写盘。
    const result = await runDshPurgeCli({ ...settings, dshPurgeAiBase: verdict.aiBase }, '--status')
    return result.ok
      ? { ok: true, output: result.output }
      : { ok: false, code: 'cli_failed', message: result.output }
  }
  const result =
    action === 'apply'
      ? await applyDshPurgeToHarness(verdict.bundle, verdict.pkgRoot)
      : await revertDshPurgeOnHarness(verdict.bundle, verdict.pkgRoot)
  return result.ok
    ? { ok: true, output: result.output }
    : { ok: false, code: 'cli_failed', message: result.output }
}

function register(store: Store, channel: Action): void {
  ipcMain.handle(`dsh-purge:${channel}`, async (event): Promise<DshPurgeResult> => {
    assertTrustedWindow(event)
    return run(store, channel)
  })
}

type Action = 'status' | 'apply' | 'revert'

/**
 * 安装插槽。以后 Kernex 交付的不只是包，还有一份 offer（见 shared 里的契约）；
 * Tavro 只按 offer 的白名单步骤执行，不认来源。
 */
function registerProvisionHandlers(store: Store): void {
  ipcMain.handle('dsh-purge:state', async (event): Promise<DshPurgeStateResult> => {
    assertTrustedWindow(event)
    if (!checkDshPurgeGate(store.getSettings(), { agent: DSH_PURGE_AGENT_ID }).allowed) {
      return { code: 'disabled', message: '未打开。' }
    }
    return readProvisionState()
  })
  ipcMain.handle('dsh-purge:install', async (event): Promise<DshPurgeResult> => {
    assertTrustedWindow(event)
    if (!checkDshPurgeGate(store.getSettings(), { agent: DSH_PURGE_AGENT_ID }).allowed) {
      return { ok: false, code: 'disabled', message: '未打开。' }
    }
    // offer 由主进程自己重新读：渲染层递上来的那份不算数。
    const state = await readProvisionState()
    if (!state.offer) {
      return {
        ok: false,
        code: 'cli_failed',
        message: state.offerError ?? '没有可用的安装 offer。'
      }
    }
    const result = await provisionDshPurge(state.offer)
    return result.ok
      ? { ok: true, output: result.log.join('\n') }
      : { ok: false, code: 'cli_failed', message: [result.reason, ...result.log].join('\n') }
  })
}

export function registerDshPurgeHandlers(store: Store): void {
  register(store, 'status')
  register(store, 'apply')
  register(store, 'revert')
  registerProvisionHandlers(store)
}
