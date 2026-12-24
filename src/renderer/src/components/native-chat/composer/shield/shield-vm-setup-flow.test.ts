import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ShieldVmRuntimeStatus } from '../../../../../../shared/security/shield-types'
import { resolveShieldVmSetupAction } from './shield-vm-setup-card-model'
import { runShieldVmSetupFlow } from './shield-vm-setup-flow'

const runtime: ShieldVmRuntimeStatus = {
  available: false,
  backend: 'orbstack',
  version: '2',
  vmName: 'orbstack',
  state: 'stopped',
  installHint: '',
  installedAppName: 'OrbStack'
}

afterEach(() => {
  vi.useRealTimers()
})

describe('runShieldVmSetupFlow launch status', () => {
  it('publishes a successful launch message without a failed step', async () => {
    vi.useFakeTimers()
    const setVmSetupProgress = vi.fn()
    const setActionNotice = vi.fn()
    const timer = { current: null as ReturnType<typeof setTimeout> | null }
    await runShieldVmSetupFlow(
      {
        shieldApi: {
          launchShieldVmApp: vi.fn(async () => ({
            ok: true,
            message: 'OrbStack 已打开',
            vmRuntime: runtime
          }))
        },
        engine: 'claude',
        snapshot: { vmRuntime: runtime, account: { id: 'acc' } },
        commitSnapshot: vi.fn(),
        setVmSetupProgress,
        setActionNotice,
        vmReprobeTimerRef: timer,
        probeHealth: vi.fn(async () => {}),
        refresh: vi.fn(async () => {}),
        gen: 1,
        isCurrent: () => true,
        startVmSetupPolling: vi.fn(),
        stopVmSetupPolling: vi.fn(),
        applyFrame: vi.fn()
      } as never,
      1
    )
    expect(setVmSetupProgress).toHaveBeenCalledWith(null)
    expect(setActionNotice).toHaveBeenCalledWith('OrbStack 已打开')
    expect(setVmSetupProgress).not.toHaveBeenCalledWith(expect.objectContaining({ step: 'failed' }))
    expect(
      resolveShieldVmSetupAction({
        runtime,
        progress: null,
        actionNotice: 'OrbStack 已打开'
      }).action
    ).not.toBe('retry')
    if (timer.current) {
      clearTimeout(timer.current)
    }
  })
})
