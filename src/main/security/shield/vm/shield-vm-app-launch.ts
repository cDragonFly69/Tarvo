import { access } from 'node:fs/promises'
import { readCheckedProcessStdout } from '../../../process-output/checked-process-stdout'
import type { ShieldLaunchVmAppResult } from '../../../../shared/security/shield-types'
import { buildHostEnv, detectVmInstallation, probeShieldVmRuntime } from './shield-vm-runtime-probe'
import { markShieldVmLaunchedByTavro } from './shield-vm-lifecycle'
import {
  noteShieldVmSetupProgress,
  settleShieldVmAutoUpdate
} from './shield-vm-setup-progress-state'

export { noteShieldVmSetupProgress, settleShieldVmAutoUpdate }

export type LaunchVmAppDeps = {
  platform?: NodeJS.Platform
  checkFileAccess?: (path: string) => Promise<void>
  runOpenApp?: (appPath: string) => Promise<void>
  runOrbStart?: (cliPath: string) => Promise<void>
  probeVmRuntime?: typeof probeShieldVmRuntime
  sleep?: (ms: number) => Promise<void>
}

async function defaultRunOpenApp(appPath: string): Promise<void> {
  await readCheckedProcessStdout({
    program: '/usr/bin/open',
    args: ['-a', appPath],
    timeoutMs: 5000
  })
}

async function defaultRunOrbStart(cliPath: string): Promise<void> {
  await readCheckedProcessStdout({
    program: cliPath,
    args: ['start'],
    timeoutMs: 15000,
    env: buildHostEnv()
  })
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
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
  markShieldVmLaunchedByTavro()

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

export {
  getShieldVmSetupProgress,
  resetShieldVmSetupStateForTests,
  setupShieldVmIsolation,
  type SetupVmIsolationDeps
} from './shield-vm-setup-run'
