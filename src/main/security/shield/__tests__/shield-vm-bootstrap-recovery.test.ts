import { describe, expect, it, vi } from 'vitest'
import type { ShieldVmRuntimeStatus } from '../../../../shared/security/shield-types'
import { bootstrapShieldVm } from '../vm/shield-vm-runtime-probe'
import { ensureShieldVmReady } from '../vm/shield-vm-orchestrator'
import {
  getShieldVmSetupProgress,
  noteShieldVmSetupProgress,
  resetShieldVmSetupStateForTests,
  settleShieldVmAutoUpdate,
  setupShieldVmIsolation
} from '../vm/shield-vm-app-launch'
import type { ShieldSettingsStore } from '../shield-settings-store'

const stale: ShieldVmRuntimeStatus = {
  networkMode: 'transparent-tun',
  available: false,
  backend: 'orbstack',
  version: '27.3.1',
  vmName: 'orbstack',
  state: 'running',
  installHint: '点击一键完成隔离配置'
}
const ready: ShieldVmRuntimeStatus = { ...stale, available: true, installHint: '' }

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

describe('ensureShieldVmReady auto-rebuild', () => {
  it('rebuilds once when the recipe is stale and returns the host once the probe is ready', async () => {
    let probes = 0
    let builds = 0
    const statuses = [stale, ready]
    const host = await ensureShieldVmReady({
      probe: async () => statuses[Math.min(probes++, statuses.length - 1)]!,
      bootstrap: async () => {
        builds += 1
        return ready
      }
    })
    expect(builds).toBe(1)
    expect(probes).toBe(2)
    expect(host).toContain('.orbstack/run/docker.sock')
  })

  it('stops after one rebuild and keeps the plain-language timeout reason', async () => {
    let builds = 0
    const progress: string[] = []
    const run = ensureShieldVmReady({
      probe: async () => stale,
      bootstrap: async () => {
        builds += 1
        throw new Error('自动更新隔离运行环境超时，请检查网络连接后点击重试。')
      },
      onProgress: (message) => progress.push(message)
    })
    await expect(run).rejects.toMatchObject({
      code: 'SHIELD_VM_UNAVAILABLE',
      message: expect.stringContaining('自动更新隔离运行环境超时')
    })
    expect(builds).toBe(1)
    expect(progress).toEqual(['检测到隔离运行环境需要更新，正在自动更新，请稍候…'])
  })

  it('rebuilds at most once when the probe stays stale and reports unavailable', async () => {
    let builds = 0
    await expect(
      ensureShieldVmReady({
        probe: async () => stale,
        bootstrap: async () => {
          builds += 1
          return stale
        }
      })
    ).rejects.toMatchObject({ code: 'SHIELD_VM_UNAVAILABLE' })
    expect(builds).toBe(1)
  })

  it('shares one rebuild across concurrent callers and allows a later one', async () => {
    const gate = deferred<ShieldVmRuntimeStatus>()
    let buildCount = 0
    let probes = 0
    const probe = async () => (probes++ === 0 ? stale : ready)
    const bootstrap = () => {
      buildCount += 1
      return gate.promise
    }
    const calls = [
      ensureShieldVmReady({ probe, bootstrap }),
      ensureShieldVmReady({ probe, bootstrap })
    ]
    await Promise.resolve()
    gate.resolve(ready)
    await Promise.all(calls)
    expect(buildCount).toBe(1)
    expect(probes).toBe(2)

    // No manual reset: the finally block must clear the in-flight promise on its own.
    let second = 0
    const host = await ensureShieldVmReady({
      probe: async () => (second++ === 0 ? stale : ready),
      bootstrap
    })
    expect(host).toContain('unix://')
    expect(buildCount).toBe(2)
  })
})

describe('bootstrapShieldVm single-flight', () => {
  it('runs one docker build for concurrent callers and clears after failure for retry', async () => {
    const gate = deferred<string>()
    let runs = 0
    let status: ShieldVmRuntimeStatus = stale
    const deps = {
      probe: async () => status,
      detect: async () => ({
        hasDocker: true,
        hasOrbStack: false,
        hasDockerSocket: false,
        hasOrbStackSocket: false
      }),
      run: async () => {
        runs += 1
        await gate.promise
        return ''
      }
    }
    const first = bootstrapShieldVm(deps)
    const second = bootstrapShieldVm(deps)
    expect(first).toBe(second)
    await Promise.resolve()
    gate.resolve('ok')
    status = ready
    const results = await Promise.all([first, second])
    expect(runs).toBe(1)
    expect(results[0]).toBe(results[1])

    // Failure clears the in-flight promise so a later attempt can rebuild again.
    let failRuns = 0
    const failing = {
      probe: async () => stale,
      detect: deps.detect,
      run: async () => {
        failRuns += 1
        throw new Error('Shield VM command timeout')
      }
    }
    await expect(bootstrapShieldVm(failing)).rejects.toThrow(
      '自动更新隔离运行环境超时，请检查网络连接后点击重试。'
    )
    await expect(bootstrapShieldVm(failing)).rejects.toThrow('自动更新隔离运行环境超时')
    expect(failRuns).toBe(2)
  })
})

describe('send-triggered auto rebuild setup progress', () => {
  it('shows an auto run while idle, settles on failure with plain-language copy, and re-arms on the next rebuild', () => {
    resetShieldVmSetupStateForTests()
    expect(getShieldVmSetupProgress()).toMatchObject({ active: false, runId: 'idle' })

    noteShieldVmSetupProgress('正在自动更新隔离运行环境，请稍候…')
    const during = getShieldVmSetupProgress()
    expect(during).toMatchObject({ active: true, step: 'configuring-isolation', stepIndex: 3 })
    expect(during.runId).not.toBe('idle')
    expect(during.message).toBe('正在自动更新隔离运行环境，请稍候…')

    noteShieldVmSetupProgress('正在重建隔离运行环境，请稍候…')
    expect(getShieldVmSetupProgress().runId).toBe(during.runId)
    expect(getShieldVmSetupProgress().message).toBe('正在重建隔离运行环境，请稍候…')

    const failed = settleShieldVmAutoUpdate('自动更新隔离运行环境超时，请检查网络连接后点击重试。')
    expect(failed).toMatchObject({ active: false, step: 'failed', runId: during.runId })
    expect(failed.error).toBe('自动更新隔离运行环境失败，请稍候点击重试。')
    expect(failed.error).not.toMatch(/timeout|docker|trace|shield/i)

    noteShieldVmSetupProgress('正在自动更新隔离运行环境，请稍候…')
    expect(getShieldVmSetupProgress()).toMatchObject({
      active: true,
      step: 'configuring-isolation'
    })
    expect(getShieldVmSetupProgress().runId).not.toBe(during.runId)
    expect(settleShieldVmAutoUpdate()).toMatchObject({ active: false, runId: 'idle' })
  })

  it('keeps an active one-click run and its step wording instead of replacing it', async () => {
    resetShieldVmSetupStateForTests()
    let releaseProbe!: () => void
    const probeGate = new Promise<void>((resolve) => {
      releaseProbe = resolve
    })
    const store = {
      updateSettings: vi.fn(async () => ({ settings: {}, health: null })),
      getSnapshot: vi.fn(async () => ({ settings: { nodes: [] }, health: null })),
      probeHealth: vi.fn(async () => ({ vmRuntime: null }))
    } as unknown as ShieldSettingsStore
    // A one-click run is active before the shared bootstrap reports its own message.
    const setup = setupShieldVmIsolation(store, undefined, {
      platform: 'darwin',
      checkFileAccess: async () => {},
      runOpenApp: vi.fn(async () => {}),
      probeVmRuntime: vi.fn(async () => {
        await probeGate
        return {
          available: true,
          backend: 'orbstack' as const,
          version: '27.0.0',
          vmName: 'orbstack',
          state: 'running' as const,
          installHint: '',
          installedAppName: 'OrbStack' as const
        }
      })
    })
    const manualRunId = getShieldVmSetupProgress().runId
    expect(getShieldVmSetupProgress()).toMatchObject({ active: true, step: 'starting-vm' })
    noteShieldVmSetupProgress('检测到隔离运行环境需要更新，正在自动更新，请稍候…')
    expect(getShieldVmSetupProgress()).toMatchObject({
      active: true,
      runId: manualRunId,
      step: 'starting-vm',
      stepIndex: 1,
      message: '检测到隔离运行环境需要更新，正在自动更新，请稍候…'
    })
    // The one-click flow owns this run; settling the auto update must not finish it early.
    expect(settleShieldVmAutoUpdate()).toMatchObject({ active: true, runId: manualRunId })
    releaseProbe()
    await expect(setup).resolves.toMatchObject({ active: false, step: 'completed' })
  })
})
