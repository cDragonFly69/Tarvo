import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { access } from 'node:fs/promises'
import { promisify } from 'node:util'
import type {
  ShieldLaunchVmAppResult,
  ShieldVmSetupProgress
} from '../../../../shared/security/shield-types'
import { autoConfigureShieldProxy } from '../shield-auto-detect'
import type { ShieldSettingsStore } from '../shield-settings-store'
import {
  bootstrapShieldVm,
  buildHostEnv,
  detectVmInstallation,
  probeShieldVmRuntime
} from './shield-vm-runtime-probe'
import {
  noteShieldVmSetupProgress,
  readShieldVmSetupProgress,
  resetShieldVmSetupProgressState,
  settleShieldVmAutoUpdate,
  writeShieldVmSetupProgress
} from './shield-vm-setup-progress-state'

export { noteShieldVmSetupProgress, settleShieldVmAutoUpdate }

const execFileAsync = promisify(execFile)

export type LaunchVmAppDeps = {
  platform?: NodeJS.Platform
  checkFileAccess?: (path: string) => Promise<void>
  runOpenApp?: (appPath: string) => Promise<void>
  runOrbStart?: (cliPath: string) => Promise<void>
  probeVmRuntime?: typeof probeShieldVmRuntime
  sleep?: (ms: number) => Promise<void>
}

export type SetupVmIsolationDeps = LaunchVmAppDeps & {
  bootstrapVm?: typeof bootstrapShieldVm
  autoConfigureProxy?: typeof autoConfigureShieldProxy
  pollIntervalMs?: number
  readyTimeoutMs?: number
}

const DEFAULT_POLL_INTERVAL_MS = 1000
const DEFAULT_READY_TIMEOUT_MS = 75_000

let activeSetupPromise: Promise<ShieldVmSetupProgress> | null = null

export function getShieldVmSetupProgress(): ShieldVmSetupProgress {
  return readShieldVmSetupProgress()
}

export function resetShieldVmSetupStateForTests(): void {
  activeSetupPromise = null
  resetShieldVmSetupProgressState()
}

async function defaultRunOpenApp(appPath: string): Promise<void> {
  await execFileAsync('/usr/bin/open', ['-a', appPath], { timeout: 5000 })
}

async function defaultRunOrbStart(cliPath: string): Promise<void> {
  await execFileAsync(cliPath, ['start'], { timeout: 15000, env: buildHostEnv() })
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function toPlainLaunchError(appName: 'OrbStack' | 'Docker', cause: unknown): string {
  const raw = cause instanceof Error ? cause.message.toLowerCase() : String(cause).toLowerCase()
  if (raw.includes('eperm') || raw.includes('eacces') || raw.includes('not permitted')) {
    return `无法自动打开 ${appName}，请在系统设置中允许权限或手动打开 ${appName} 后重试。`
  }
  return `启动 ${appName} 失败，请确认软件可正常打开后点击重试。`
}

export async function launchLocalVmApp(
  deps: LaunchVmAppDeps = {}
): Promise<ShieldLaunchVmAppResult> {
  const platform = deps.platform ?? process.platform
  const checkAccess = deps.checkFileAccess ?? ((p: string) => access(p))
  const runOpen = deps.runOpenApp ?? defaultRunOpenApp
  const runOrbStart = deps.runOrbStart ?? defaultRunOrbStart
  const probeVm = deps.probeVmRuntime ?? probeShieldVmRuntime
  const sleep = deps.sleep ?? defaultSleep

  if (platform !== 'darwin') {
    return {
      ok: false,
      vmRuntime: await probeVm(),
      message: '仅支持在 macOS 上自动启动 OrbStack 或 Docker。'
    }
  }

  const installation = await detectVmInstallation(platform, checkAccess)
  if (!installation.installedAppName) {
    return {
      ok: false,
      vmRuntime: await probeVm(),
      message: '未在本机找到 OrbStack 或 Docker，请先安装其中之一。'
    }
  }

  const appName = installation.installedAppName
  if (installation.installedAppPath) {
    await runOpen(installation.installedAppPath)
  } else if (appName === 'OrbStack' && installation.orbCliPath) {
    await runOrbStart(installation.orbCliPath)
  } else if (appName === 'Docker') {
    await runOpen('Docker')
  }

  let vmRuntime = await probeVm()
  for (let attempt = 0; attempt < 2 && vmRuntime.state !== 'running'; attempt += 1) {
    await sleep(1000)
    vmRuntime = await probeVm()
  }

  return {
    ok: true,
    appName,
    vmRuntime,
    message: vmRuntime.state === 'running' ? `${appName} 已启动` : `正在启动 ${appName}，请稍候…`
  }
}

export async function setupShieldVmIsolation(
  store: ShieldSettingsStore,
  params?: { agent?: string; accountKey?: string },
  deps: SetupVmIsolationDeps = {}
): Promise<ShieldVmSetupProgress> {
  if (activeSetupPromise) {
    return activeSetupPromise
  }

  const platform = deps.platform ?? process.platform
  const checkAccess = deps.checkFileAccess ?? ((p: string) => access(p))
  const runOpen = deps.runOpenApp ?? defaultRunOpenApp
  const runOrbStart = deps.runOrbStart ?? defaultRunOrbStart
  const probeVm = deps.probeVmRuntime ?? probeShieldVmRuntime
  const bootstrapVm =
    deps.bootstrapVm ?? (() => bootstrapShieldVm({ onProgress: noteShieldVmSetupProgress }))
  const autoConfigureProxy = deps.autoConfigureProxy ?? autoConfigureShieldProxy
  const sleep = deps.sleep ?? defaultSleep
  const pollIntervalMs = deps.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS
  const readyTimeoutMs = deps.readyTimeoutMs ?? DEFAULT_READY_TIMEOUT_MS

  const runId = randomUUID()
  // A send-triggered auto rebuild may own the shared progress row; a one-click run only
  // writes while it is the current owner, so a stale manual run can never clobber it.
  const ownsProgress = () => readShieldVmSetupProgress().runId === runId
  const updateProgress = (
    patch: Omit<ShieldVmSetupProgress, 'runId' | 'totalSteps' | 'updatedAt'>
  ): ShieldVmSetupProgress => {
    if (!ownsProgress()) {
      return readShieldVmSetupProgress()
    }
    return writeShieldVmSetupProgress({
      runId,
      totalSteps: 3,
      updatedAt: Date.now(),
      ...patch
    })
  }

  writeShieldVmSetupProgress({
    runId,
    active: true,
    totalSteps: 3,
    updatedAt: Date.now(),
    step: 'starting-vm',
    stepIndex: 1,
    message: '正在准备虚拟环境…'
  })

  const run = async (): Promise<ShieldVmSetupProgress> => {
    if (platform !== 'darwin') {
      return updateProgress({
        active: false,
        step: 'failed',
        stepIndex: 1,
        message: '仅支持在 macOS 桌面端开启完全隔离',
        error: '仅支持在 macOS 桌面端开启完全隔离'
      })
    }

    let vmRuntime = await probeVm()
    const installation = await detectVmInstallation(platform, checkAccess)
    const appName = vmRuntime.installedAppName ?? installation.installedAppName

    if (vmRuntime.state === 'missing' && !appName) {
      return updateProgress({
        active: false,
        step: 'failed',
        stepIndex: 1,
        vmRuntime,
        message: '未在本机检测到 OrbStack 或 Docker，请先安装后再试。',
        error: '未在本机检测到 OrbStack 或 Docker，请先安装后再试。'
      })
    }

    const targetAppName = appName ?? 'OrbStack'

    // Step 1: Launch VM app if not yet running
    if (vmRuntime.state !== 'running') {
      updateProgress({
        active: true,
        step: 'starting-vm',
        stepIndex: 1,
        appName: targetAppName,
        vmRuntime,
        message: `正在启动 ${targetAppName}…`
      })
      try {
        if (installation.installedAppPath) {
          await runOpen(installation.installedAppPath)
        } else if (targetAppName === 'OrbStack' && installation.orbCliPath) {
          await runOrbStart(installation.orbCliPath)
        } else {
          await runOpen(targetAppName)
        }
      } catch (cause) {
        const msg = toPlainLaunchError(targetAppName, cause)
        return updateProgress({
          active: false,
          step: 'failed',
          stepIndex: 1,
          appName: targetAppName,
          vmRuntime,
          message: msg,
          error: msg
        })
      }

      // Step 2: Poll until VM runtime is running
      updateProgress({
        active: true,
        step: 'waiting-ready',
        stepIndex: 2,
        appName: targetAppName,
        vmRuntime,
        message: '正在等待虚拟环境就绪…'
      })

      const deadline = Date.now() + readyTimeoutMs
      vmRuntime = await probeVm()
      while (vmRuntime.state !== 'running' && Date.now() < deadline) {
        await sleep(pollIntervalMs)
        vmRuntime = await probeVm()
      }

      if (vmRuntime.state !== 'running') {
        const msg = `等待 ${targetAppName} 启动超时，请确认软件已正常运行后点击重试。`
        return updateProgress({
          active: false,
          step: 'failed',
          stepIndex: 2,
          appName: targetAppName,
          vmRuntime,
          message: msg,
          error: msg
        })
      }
    }

    // Step 3: Prepare isolated environment, update settings, auto-configure proxy, and run health check
    updateProgress({
      active: true,
      step: 'configuring-isolation',
      stepIndex: 3,
      appName: targetAppName,
      vmRuntime,
      message: '正在完成完全隔离配置与体检…'
    })

    try {
      if (!vmRuntime.available) {
        vmRuntime = await bootstrapVm()
        if (!vmRuntime.available) {
          const msg = '完全隔离运行环境尚未准备就绪，请点击重试。'
          return updateProgress({
            active: false,
            step: 'failed',
            stepIndex: 3,
            appName: targetAppName,
            vmRuntime,
            message: msg,
            error: msg
          })
        }
      }

      await store.updateSettings({
        enabled: true,
        isolationTier: 'vm-isolation'
      })

      const currentSnapshot = await store.getSnapshot(params)
      if (currentSnapshot.settings.nodes.length === 0) {
        await autoConfigureProxy(store, params).catch(() => null)
      }

      await store.probeHealth({
        agent: params?.agent,
        accountKey: params?.accountKey,
        forceRefresh: true
      })

      const finalSnapshot = await store.getSnapshot(params)
      return updateProgress({
        active: false,
        step: 'completed',
        stepIndex: 3,
        appName: targetAppName,
        vmRuntime: finalSnapshot.health?.vmRuntime ?? vmRuntime,
        snapshot: finalSnapshot,
        message: '已开启完全隔离'
      })
    } catch {
      const msg = '隔离环境配置失败，请检查网络连接或磁盘空间后点击重试。'
      return updateProgress({
        active: false,
        step: 'failed',
        stepIndex: 3,
        appName: targetAppName,
        vmRuntime,
        message: msg,
        error: msg
      })
    }
  }

  activeSetupPromise = run().finally(() => {
    activeSetupPromise = null
  })
  return activeSetupPromise
}
