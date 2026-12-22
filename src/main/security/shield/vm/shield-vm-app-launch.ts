import { execFile } from 'node:child_process'
import { access } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import type { ShieldLaunchVmAppResult } from '../../../../shared/security/shield-types'
import { probeShieldVmRuntime } from './shield-vm-runtime-probe'

const execFileAsync = promisify(execFile)

export type LaunchVmAppDeps = {
  platform?: NodeJS.Platform
  checkFileAccess?: (path: string) => Promise<void>
  runOpenApp?: (appPath: string) => Promise<void>
  probeVmRuntime?: typeof probeShieldVmRuntime
  sleep?: (ms: number) => Promise<void>
}

async function defaultRunOpenApp(appPath: string): Promise<void> {
  await execFileAsync('/usr/bin/open', ['-a', appPath], { timeout: 5000 })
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
  const probeVm = deps.probeVmRuntime ?? probeShieldVmRuntime
  const sleep = deps.sleep ?? defaultSleep

  if (platform !== 'darwin') {
    return {
      ok: false,
      vmRuntime: await probeVm(),
      message: '仅支持在 macOS 上自动启动 OrbStack 或 Docker。'
    }
  }

  const userAppsDir = join(homedir(), 'Applications')
  const candidates: readonly { appName: 'OrbStack' | 'Docker'; appPath: string }[] = [
    { appName: 'OrbStack', appPath: '/Applications/OrbStack.app' },
    { appName: 'OrbStack', appPath: join(userAppsDir, 'OrbStack.app') },
    { appName: 'Docker', appPath: '/Applications/Docker.app' },
    { appName: 'Docker', appPath: join(userAppsDir, 'Docker.app') }
  ]

  let found: { appName: 'OrbStack' | 'Docker'; appPath: string } | null = null
  for (const candidate of candidates) {
    const exists = await checkAccess(candidate.appPath).then(
      () => true,
      () => false
    )
    if (exists) {
      found = candidate
      break
    }
  }

  if (!found) {
    return {
      ok: false,
      vmRuntime: await probeVm(),
      message: '未在本机找到 OrbStack 或 Docker 应用，请先安装其中之一。'
    }
  }

  await runOpen(found.appPath)

  let vmRuntime = await probeVm()
  for (let attempt = 0; attempt < 2 && vmRuntime.state !== 'running'; attempt += 1) {
    await sleep(1000)
    vmRuntime = await probeVm()
  }

  return {
    ok: true,
    appName: found.appName,
    vmRuntime,
    message:
      vmRuntime.state === 'running'
        ? `${found.appName} 已启动`
        : `正在启动 ${found.appName}，请稍候…`
  }
}
