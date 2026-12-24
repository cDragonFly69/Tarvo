import { afterEach, describe, expect, it, vi } from 'vitest'
import type {
  ShieldSettings,
  ShieldVmRuntimeStatus
} from '../../../../shared/security/shield-types'
import { DEFAULT_SHIELD_SETTINGS } from '../../../../shared/security/shield-types'
import {
  cancelVmMemoryReclaim,
  configureShieldVmLifecycleForTests,
  handleShieldIsolationTransition,
  readVmMemoryReclaim,
  reclaimShieldVmOnQuit,
  reclaimVmMemoryNow,
  resetShieldVmLifecycleForTests,
  retainShieldVmContainer,
  VM_MEMORY_RECLAIM_DELAY_MS
} from '../vm/shield-vm-lifecycle'
import type { ShieldVmCommandRunner } from '../vm/shield-vm-reclaim-actions'

const TAVRO_ID = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'
const TAVRO_NAME = `tavro-${TAVRO_ID}`
const TAVRO_NET = `${TAVRO_NAME}-net`

const baseSettings: ShieldSettings = {
  ...DEFAULT_SHIELD_SETTINGS,
  enabled: true,
  isolationTier: 'vm-isolation'
}

function runtime(
  backend: ShieldVmRuntimeStatus['backend'],
  vmName: string | null
): ShieldVmRuntimeStatus {
  return {
    available: true,
    backend,
    version: '1',
    vmName,
    state: 'running',
    installHint: ''
  }
}

function harness(options: {
  names?: string
  runningIds?: string
  runningNames?: string
  probe?: ShieldVmRuntimeStatus
}) {
  const calls: string[][] = []
  let removed = new Set<string>()
  const listed = (options.names ?? '').split('\n').filter(Boolean)
  const run: ShieldVmCommandRunner = vi.fn(async (file, args) => {
    calls.push([file, ...args])
    if (args.includes('rm') && args.includes('-f')) {
      removed.add(args.at(-1) ?? '')
      return ''
    }
    if (args.includes('ps') && args.includes('-a')) {
      return listed.filter((name) => !removed.has(name)).join('\n')
    }
    if (args.includes('ps') && args.includes('-q')) {
      return options.runningIds ?? ''
    }
    if (args.includes('ps')) {
      return options.runningNames ?? ''
    }
    return ''
  })
  let pending: (() => void) | null = null
  let delay = 0
  configureShieldVmLifecycleForTests({
    now: () => 1_000,
    delayMs: VM_MEMORY_RECLAIM_DELAY_MS,
    schedule: (fn, ms) => {
      delay = ms
      pending = fn
      return {
        cancel: () => {
          pending = null
        }
      }
    },
    run,
    probe: async () => options.probe ?? runtime('orbstack', 'orbstack')
  })
  return {
    calls,
    run,
    delay: () => delay,
    fire: () => {
      const fn = pending
      pending = null
      fn?.()
    },
    stillScheduled: () => pending !== null
  }
}

afterEach(() => {
  resetShieldVmLifecycleForTests()
})

describe('shield vm memory reclaim', () => {
  it('removes only exact tavro session containers and keeps every other name', async () => {
    const box = harness({
      names: ['postgres', 'tavro-probe-extra', TAVRO_NAME, TAVRO_NET, 'web'].join('\n'),
      runningIds: ''
    })
    const release = retainShieldVmContainer('not-a-tavro-name')
    release()
    await handleShieldIsolationTransition({
      before: baseSettings,
      after: { ...baseSettings, enabled: false, isolationTier: 'off' },
      deferredSessions: 0
    })
    const removed = box.calls
      .filter((args) => args[0] === 'docker' && args.includes('rm'))
      .map((args) => args.at(-1))
    expect(removed).toEqual([TAVRO_NAME, TAVRO_NET])
    expect(box.calls.some((args) => args.includes('postgres') || args.includes('web'))).toBe(false)
    expect(readVmMemoryReclaim().state).toBe('scheduled')
    expect(box.delay()).toBe(120_000)
    expect(readVmMemoryReclaim().executeAt).toBe(1_000 + 120_000)
  })

  it('refuses to pause the virtual environment while another container is running', async () => {
    const box = harness({
      names: 'postgres',
      runningIds: 'abc123',
      runningNames: 'postgres'
    })
    await handleShieldIsolationTransition({
      before: baseSettings,
      after: { ...baseSettings, enabled: false, isolationTier: 'off' },
      deferredSessions: 0
    })
    expect(readVmMemoryReclaim()).toMatchObject({
      state: 'kept-other-containers',
      message: '检测到还有其他容器在运行，已保留虚拟环境'
    })
    expect(box.stillScheduled()).toBe(false)
    const now = await reclaimVmMemoryNow()
    expect(now.state).toBe('kept-other-containers')
    expect(box.calls.some((args) => args[0] === 'orbctl' || args[0] === 'limactl')).toBe(false)
  })

  it('schedules a 2 minute pause and cancels it when full isolation turns back on', async () => {
    const box = harness({ runningIds: '' })
    await handleShieldIsolationTransition({
      before: baseSettings,
      after: { ...baseSettings, enabled: false, isolationTier: 'off' },
      deferredSessions: 0
    })
    expect(readVmMemoryReclaim().state).toBe('scheduled')
    await handleShieldIsolationTransition({
      before: { ...baseSettings, enabled: false, isolationTier: 'off' },
      after: baseSettings,
      deferredSessions: 0
    })
    expect(readVmMemoryReclaim().state).toBe('idle')
    expect(box.stillScheduled()).toBe(false)
    box.fire()
    await vi.waitFor(() => {
      expect(box.calls.some((args) => args[0] === 'orbctl')).toBe(false)
    })
  })

  it('releases memory immediately with the backend stop command', async () => {
    const orb = harness({ runningIds: '' })
    const stopped = await reclaimVmMemoryNow()
    expect(stopped).toMatchObject({
      state: 'reclaimed',
      message: '已暂停虚拟环境释放内存'
    })
    expect(orb.calls).toContainEqual(['orbctl', 'stop'])

    resetShieldVmLifecycleForTests()
    const lima = harness({
      runningIds: '',
      probe: runtime('lima-vz', 'tavro')
    })
    await reclaimVmMemoryNow()
    expect(lima.calls).toContainEqual(['limactl', 'stop', 'tavro'])
  })

  it('does not schedule a pause when auto release is off, and keeps retained sessions', async () => {
    const box = harness({
      names: `${TAVRO_NAME}\n${TAVRO_NET}\npostgres`,
      runningIds: ''
    })
    const release = retainShieldVmContainer(TAVRO_NAME)
    await handleShieldIsolationTransition({
      before: baseSettings,
      after: { ...baseSettings, enabled: false, isolationTier: 'off', autoStopVmOnClose: false },
      deferredSessions: 0
    })
    expect(readVmMemoryReclaim().state).toBe('idle')
    expect(box.stillScheduled()).toBe(false)
    expect(box.calls.some((args) => args.includes('rm'))).toBe(false)
    release()
    cancelVmMemoryReclaim()
    await handleShieldIsolationTransition({
      before: baseSettings,
      after: { ...baseSettings, enabled: false, isolationTier: 'off', autoStopVmOnClose: false },
      deferredSessions: 0
    })
    expect(box.calls.filter((args) => args.includes('rm')).map((args) => args.at(-1))).toEqual([
      TAVRO_NAME,
      TAVRO_NET
    ])
    expect(box.calls.some((args) => args[0] === 'orbctl')).toBe(false)
  })

  it('on quit sweeps tavro containers and pauses only when this app launched the environment', async () => {
    const quiet = harness({ names: TAVRO_NAME, runningIds: '' })
    await reclaimShieldVmOnQuit({ autoStop: true, launchedByTavro: false, timeoutMs: 200 })
    expect(quiet.calls.some((args) => args.includes('rm'))).toBe(true)
    expect(quiet.calls.some((args) => args[0] === 'orbctl')).toBe(false)

    resetShieldVmLifecycleForTests()
    const launched = harness({ names: '', runningIds: '' })
    await reclaimShieldVmOnQuit({ autoStop: false, launchedByTavro: true, timeoutMs: 200 })
    expect(launched.calls).toContainEqual(['orbctl', 'stop'])

    resetShieldVmLifecycleForTests()
    const busy = harness({ runningIds: 'abc', runningNames: 'postgres' })
    await reclaimShieldVmOnQuit({ autoStop: true, launchedByTavro: true, timeoutMs: 200 })
    expect(busy.calls.some((args) => args[0] === 'orbctl')).toBe(false)
  })

  it('records a structured reason instead of only a display string', async () => {
    harness({ probe: runtime('none', null) })
    await handleShieldIsolationTransition({
      before: baseSettings,
      after: { ...baseSettings, enabled: false, isolationTier: 'off' },
      deferredSessions: 0
    })
    expect(readVmMemoryReclaim()).toMatchObject({
      state: 'idle',
      reason: 'probe-unavailable'
    })

    resetShieldVmLifecycleForTests()
    const release = retainShieldVmContainer(TAVRO_NAME)
    harness({ runningIds: '' })
    await handleShieldIsolationTransition({
      before: baseSettings,
      after: { ...baseSettings, enabled: false, isolationTier: 'off' },
      deferredSessions: 0
    })
    expect(readVmMemoryReclaim().reason).toBe('active-sessions')
    release()
  })

  it('cuts off a stuck probe with Promise.race before quit can wait on it', async () => {
    configureShieldVmLifecycleForTests({
      probe: () => new Promise<ShieldVmRuntimeStatus>(() => undefined),
      run: vi.fn(async () => {
        throw new Error('pause must not run after the probe stalls')
      })
    })
    const started = Date.now()
    await reclaimShieldVmOnQuit({ autoStop: true, launchedByTavro: true, timeoutMs: 40 })
    expect(Date.now() - started).toBeLessThan(1_000)
  })
})
