import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ShieldSettingsStore } from '../shield-settings-store'
import {
  getShieldVmSetupProgress,
  launchLocalVmApp,
  resetShieldVmSetupStateForTests,
  setupShieldVmIsolation
} from '../vm/shield-vm-app-launch'

function createMockStore() {
  let settings = {
    enabled: false,
    isolationTier: 'seatbelt-standard' as const,
    killSwitchEnabled: true,
    blockOnExitDrift: true,
    scrubEnvironment: true,
    blockPersonalPrivacyPaths: true,
    nodes: [] as { id: string; name: string; protocol: 'socks5'; host: string; port: number }[],
    bindings: []
  }
  const store = {
    updateSettings: vi.fn(async (patch) => {
      settings = { ...settings, ...patch }
      return { settings, health: null }
    }),
    getSnapshot: vi.fn(async () => ({
      settings,
      health: {
        vmRuntime: {
          available: true,
          backend: 'orbstack' as const,
          version: '27.0.0',
          vmName: 'orbstack',
          state: 'running' as const,
          installHint: '',
          installedAppName: 'OrbStack' as const
        },
        probedAt: Date.now(),
        staleAfterMs: 1800_000,
        dnsLeak: false,
        ipv6Leak: false,
        seatbeltAvailable: true,
        killSwitchReady: true,
        driftDetected: false
      }
    })),
    probeHealth: vi.fn(async () => ({
      vmRuntime: {
        available: true,
        backend: 'orbstack' as const,
        version: '27.0.0',
        vmName: 'orbstack',
        state: 'running' as const,
        installHint: '',
        installedAppName: 'OrbStack' as const
      },
      probedAt: Date.now(),
      staleAfterMs: 1800_000,
      dnsLeak: false,
      ipv6Leak: false,
      seatbeltAvailable: true,
      killSwitchReady: true,
      driftDetected: false
    }))
  }
  return store as unknown as ShieldSettingsStore & {
    updateSettings: ReturnType<typeof vi.fn>
    getSnapshot: ReturnType<typeof vi.fn>
    probeHealth: ReturnType<typeof vi.fn>
  }
}

const accessFor = (paths: readonly string[]) => {
  const set = new Set(paths)
  return async (target: string) => {
    if (!set.has(target)) {
      throw new Error('ENOENT')
    }
  }
}

afterEach(() => {
  resetShieldVmSetupStateForTests()
  vi.restoreAllMocks()
})

describe('shield-vm-app-launch', () => {
  it('completes one-click OrbStack launch, polling, bootstrap, proxy auto-configure, and health probe', async () => {
    const store = createMockStore()
    let probeCalls = 0
    const probeVmRuntime = vi.fn(async () => {
      probeCalls += 1
      if (probeCalls <= 2) {
        return {
          available: false,
          backend: 'orbstack' as const,
          version: null,
          vmName: 'orbstack',
          state: 'stopped' as const,
          installHint: '启动 OrbStack',
          installedAppName: 'OrbStack' as const
        }
      }
      return {
        available: false,
        backend: 'orbstack' as const,
        version: '27.0.0',
        vmName: 'orbstack',
        state: 'running' as const,
        installHint: '点击一键完成隔离配置',
        installedAppName: 'OrbStack' as const
      }
    })
    const runOpenApp = vi.fn(async () => {})
    const bootstrapVm = vi.fn(async () => ({
      available: true,
      backend: 'orbstack' as const,
      version: '27.0.0',
      vmName: 'orbstack',
      state: 'running' as const,
      installHint: '',
      installedAppName: 'OrbStack' as const
    }))
    const autoConfigureProxy = vi.fn(async () => ({
      ok: true,
      snapshot: await store.getSnapshot(),
      message: 'ok'
    }))

    const progress = await setupShieldVmIsolation(
      store,
      { agent: 'claude' },
      {
        platform: 'darwin',
        checkFileAccess: accessFor(['/Applications/OrbStack.app']),
        runOpenApp,
        probeVmRuntime,
        bootstrapVm,
        autoConfigureProxy,
        sleep: async () => {},
        pollIntervalMs: 1,
        readyTimeoutMs: 1000
      }
    )

    expect(runOpenApp).toHaveBeenCalledWith('/Applications/OrbStack.app')
    expect(bootstrapVm).toHaveBeenCalledTimes(1)
    expect(autoConfigureProxy).toHaveBeenCalledTimes(1)
    expect(store.updateSettings).toHaveBeenCalledWith({
      enabled: true,
      isolationTier: 'vm-isolation'
    })
    expect(store.probeHealth).toHaveBeenCalledWith({
      agent: 'claude',
      accountKey: undefined,
      forceRefresh: true
    })
    expect(progress).toMatchObject({
      active: false,
      step: 'completed',
      stepIndex: 3,
      totalSteps: 3,
      appName: 'OrbStack'
    })
    expect(getShieldVmSetupProgress()?.step).toBe('completed')
  })

  it('times out cleanly with plain-language error when VM runtime fails to become ready', async () => {
    const store = createMockStore()
    const probeVmRuntime = vi.fn(async () => ({
      available: false,
      backend: 'orbstack' as const,
      version: null,
      vmName: 'orbstack',
      state: 'stopped' as const,
      installHint: '启动 OrbStack',
      installedAppName: 'OrbStack' as const
    }))

    const progress = await setupShieldVmIsolation(store, undefined, {
      platform: 'darwin',
      checkFileAccess: accessFor(['/Applications/OrbStack.app']),
      runOpenApp: vi.fn(async () => {}),
      probeVmRuntime,
      sleep: async () => {},
      pollIntervalMs: 1,
      readyTimeoutMs: -1
    })

    expect(progress).toMatchObject({
      active: false,
      step: 'failed',
      stepIndex: 2,
      appName: 'OrbStack'
    })
    expect(progress.error).toContain('超时')
    expect(progress.error).not.toMatch(/Seatbelt|Kill-Switch|Wave|socket|TUN/i)
  })

  it('returns plain-language permission error when open fails with EPERM', async () => {
    const store = createMockStore()
    const progress = await setupShieldVmIsolation(store, undefined, {
      platform: 'darwin',
      checkFileAccess: accessFor(['/Applications/Docker.app']),
      runOpenApp: vi.fn(async () => {
        throw new Error('EPERM: operation not permitted')
      }),
      probeVmRuntime: vi.fn(async () => ({
        available: false,
        backend: 'container' as const,
        version: null,
        vmName: 'desktop-linux',
        state: 'stopped' as const,
        installHint: '启动 Docker Desktop',
        installedAppName: 'Docker' as const
      }))
    })

    expect(progress).toMatchObject({
      active: false,
      step: 'failed',
      stepIndex: 1,
      appName: 'Docker'
    })
    expect(progress.error).toContain('权限')
  })

  it('returns missing message in launchLocalVmApp when neither OrbStack nor Docker is installed', async () => {
    const res = await launchLocalVmApp({
      platform: 'darwin',
      checkFileAccess: async () => {
        throw new Error('ENOENT')
      },
      probeVmRuntime: vi.fn(async () => ({
        available: false,
        backend: 'none' as const,
        version: null,
        vmName: null,
        state: 'missing' as const,
        installHint: '请先安装 OrbStack 或 Docker'
      }))
    })
    expect(res.ok).toBe(false)
    expect(res.message).toContain('OrbStack')
  })

  it('reports active progress with its runId immediately and returns a fresh idle frame after reset', async () => {
    resetShieldVmSetupStateForTests()
    expect(getShieldVmSetupProgress()).toMatchObject({ active: false, message: '' })
    const store = createMockStore()
    let releaseProbe!: () => void
    const gate = new Promise<void>((resolve) => {
      releaseProbe = resolve
    })
    const setupPromise = setupShieldVmIsolation(store, undefined, {
      platform: 'darwin',
      checkFileAccess: accessFor(['/Applications/OrbStack.app']),
      runOpenApp: vi.fn(async () => {}),
      probeVmRuntime: vi.fn(async () => {
        await gate
        return {
          available: true,
          backend: 'orbstack' as const,
          version: '27.0.0',
          vmName: 'orbstack',
          state: 'running' as const,
          installHint: '',
          installedAppName: 'OrbStack' as const
        }
      }),
      sleep: async () => {},
      pollIntervalMs: 1,
      readyTimeoutMs: 1000
    })

    const during = getShieldVmSetupProgress()
    expect(during.active).toBe(true)
    expect(during.runId).not.toBe('idle')
    expect(during.message).toBe('正在准备虚拟环境…')

    const concurrent = setupShieldVmIsolation(store, undefined, { platform: 'darwin' })
    releaseProbe()
    const [finalProgress, duplicate] = await Promise.all([setupPromise, concurrent])
    expect(duplicate.runId).toBe(finalProgress.runId)
    expect(finalProgress).toMatchObject({ active: false, step: 'completed' })
    expect(getShieldVmSetupProgress()).toEqual({ ...finalProgress })
  })
})
