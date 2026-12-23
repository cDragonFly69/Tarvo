import { describe, expect, it } from 'vitest'
import type { ShieldVmRuntimeStatus } from '../../../../shared/security/shield-types'
import { bootstrapShieldVm, resetShieldVmBootstrapForTests } from '../vm/shield-vm-runtime-probe'
import { ensureShieldVmReady, resetShieldVmReadyForTests } from '../vm/shield-vm-orchestrator'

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
    resetShieldVmReadyForTests()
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
    resetShieldVmReadyForTests()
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
    resetShieldVmReadyForTests()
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
    resetShieldVmReadyForTests()
    resetShieldVmBootstrapForTests()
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

    resetShieldVmReadyForTests()
    const host = await ensureShieldVmReady({ probe: async () => ready, bootstrap })
    expect(host).toContain('unix://')
  })
})

describe('bootstrapShieldVm single-flight', () => {
  it('runs one docker build for concurrent callers and clears after failure for retry', async () => {
    resetShieldVmBootstrapForTests()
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
    resetShieldVmBootstrapForTests()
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
