import { beforeEach, describe, expect, it } from 'vitest'
import {
  cancelAllDeferredStartupTasks,
  cancelDeferredStartupTask,
  createDeferredStartupTask,
  deferUntilComposerTimeToType,
  deferUntilRendererHydrated,
  getDeferredStartupTask,
  resetDeferredStartupRegistryForTests,
  triggerDeferredStartupTaskNow
} from './deferred-startup-task'
import {
  notifyComposerTimeToTypeReached,
  resetComposerTimeToTypeForTests
} from './composer-time-to-type'
import {
  isRendererStartupHydrated,
  notifyRendererStartupHydrated,
  resetRendererStartupHydratedForTests
} from './renderer-startup-hydration'

type TimerRecord = { id: number; callback: () => void; ms: number }

function harness() {
  let nextId = 1
  const timers = new Map<number, TimerRecord>()
  const runs: (() => void)[] = []
  return {
    timers,
    runs,
    setTimer(callback: () => void, ms: number): ReturnType<typeof setTimeout> {
      const record = { id: nextId++, callback, ms }
      timers.set(record.id, record)
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: test timer handle only crosses clearTimer.
      return record.id as unknown as ReturnType<typeof setTimeout>
    },
    clearTimer(handle: ReturnType<typeof setTimeout>): void {
      timers.delete(handle as unknown as number)
    },
    scheduleRun(run: () => void): void {
      runs.push(run)
    },
    fireTimers(): void {
      for (const record of timers.values()) {
        timers.delete(record.id)
        record.callback()
      }
    },
    flushRuns(): void {
      for (const run of runs.splice(0)) {
        run()
      }
    }
  }
}

beforeEach(() => {
  resetRendererStartupHydratedForTests()
  resetComposerTimeToTypeForTests()
  resetDeferredStartupRegistryForTests()
})

describe('deferred startup tasks wait for renderer hydration or a bounded fallback', () => {
  it('does not run before hydration, then runs once asynchronously off the hydration tick', () => {
    const h = harness()
    const events: string[] = []
    const task = createDeferredStartupTask({
      name: 'seed',
      fallbackMs: 15_000,
      run: () => events.push('run'),
      onTrigger: (trigger) => events.push(`trigger:${trigger}`),
      setTimer: h.setTimer,
      clearTimer: h.clearTimer,
      scheduleRun: h.scheduleRun
    })
    task.start()
    expect(task.state()).toBe('pending')
    expect(h.timers.size).toBe(1)
    expect(events).toEqual([])
    notifyRendererStartupHydrated()
    expect(events).toEqual([])
    expect(h.runs).toHaveLength(1)
    expect(h.timers.size).toBe(0)
    h.flushRuns()
    expect(events).toEqual(['trigger:hydration', 'run'])
    expect(task.state()).toBe('completed')
    notifyRendererStartupHydrated()
    h.fireTimers()
    h.flushRuns()
    expect(events).toEqual(['trigger:hydration', 'run'])
  })

  it('fires from the fallback timer when hydration never arrives', () => {
    const h = harness()
    const triggers: string[] = []
    const task = createDeferredStartupTask({
      name: 'fallback',
      fallbackMs: 15_000,
      run: () => {},
      onTrigger: (trigger) => triggers.push(trigger),
      setTimer: h.setTimer,
      clearTimer: h.clearTimer,
      scheduleRun: h.scheduleRun
    })
    task.start()
    h.fireTimers()
    h.flushRuns()
    expect(triggers).toEqual(['fallback'])
    expect(task.state()).toBe('completed')
  })

  it('runs immediately on demand and cancels the pending hydration/fallback trigger', () => {
    const h = harness()
    const triggers: string[] = []
    const task = createDeferredStartupTask({
      name: 'on-demand',
      fallbackMs: 15_000,
      run: () => {},
      onTrigger: (trigger) => triggers.push(trigger),
      setTimer: h.setTimer,
      clearTimer: h.clearTimer,
      scheduleRun: h.scheduleRun
    })
    task.start()
    expect(task.runNow()).toBe(true)
    expect(h.timers.size).toBe(0)
    h.flushRuns()
    expect(triggers).toEqual(['immediate'])
    notifyRendererStartupHydrated()
    h.fireTimers()
    h.flushRuns()
    expect(triggers).toEqual(['immediate'])
    expect(task.runNow()).toBe(false)
  })

  it('starts immediately when the renderer already hydrated and stays cancellable', () => {
    notifyRendererStartupHydrated()
    const h = harness()
    const job: string[] = []
    const task = createDeferredStartupTask({
      name: 'late',
      fallbackMs: 1_000,
      run: () => job.push('run'),
      setTimer: h.setTimer,
      clearTimer: h.clearTimer,
      scheduleRun: h.scheduleRun
    })
    task.start()
    expect(h.timers.size).toBe(0)
    h.flushRuns()
    expect(job).toEqual(['run'])

    const cancelled = createDeferredStartupTask({
      name: 'cancelled',
      fallbackMs: 1_000,
      run: () => job.push('cancelled-run'),
      setTimer: h.setTimer,
      clearTimer: h.clearTimer,
      scheduleRun: h.scheduleRun
    })
    cancelled.start()
    cancelled.cancel()
    h.flushRuns()
    expect(cancelled.state()).toBe('cancelled')
    expect(job).toEqual(['run'])
  })

  it('contains task failures instead of leaking into the startup tick', () => {
    const h = harness()
    const errors: unknown[] = []
    const task = createDeferredStartupTask({
      name: 'fails',
      fallbackMs: 1,
      run: () => {
        throw new Error('boom')
      },
      onError: (error) => errors.push(error),
      setTimer: h.setTimer,
      clearTimer: h.clearTimer,
      scheduleRun: h.scheduleRun
    })
    task.start()
    task.runNow()
    expect(() => h.flushRuns()).not.toThrow()
    expect(errors).toHaveLength(1)
    expect(task.state()).toBe('completed')
  })

  it('registers deferred tasks for on-demand triggering and cancellation by name', () => {
    const h = harness()
    const ran: string[] = []
    deferUntilRendererHydrated('plugin-marketplace-seed', () => ran.push('seed'), {
      fallbackMs: 100,
      setTimer: h.setTimer,
      clearTimer: h.clearTimer,
      scheduleRun: h.scheduleRun
    })
    expect(getDeferredStartupTask('plugin-marketplace-seed')?.state()).toBe('pending')
    expect(triggerDeferredStartupTaskNow('plugin-marketplace-seed')).toBe(true)
    h.flushRuns()
    expect(ran).toEqual(['seed'])
    deferUntilRendererHydrated('other', () => ran.push('other'), {
      fallbackMs: 100,
      setTimer: h.setTimer,
      clearTimer: h.clearTimer,
      scheduleRun: h.scheduleRun
    })
    expect(cancelDeferredStartupTask('other')).toBe(true)
    expect(getDeferredStartupTask('other')?.state()).toBe('cancelled')
    expect(isRendererStartupHydrated()).toBe(false)
  })

  it('cancels a running task whose queued callback has not run yet', () => {
    const h = harness()
    const ran: string[] = []
    deferUntilRendererHydrated('queued-running', () => ran.push('run'), {
      fallbackMs: 100,
      setTimer: h.setTimer,
      clearTimer: h.clearTimer,
      scheduleRun: h.scheduleRun
    })
    notifyRendererStartupHydrated()
    expect(getDeferredStartupTask('queued-running')?.state()).toBe('running')
    expect(h.runs).toHaveLength(1)
    expect(cancelDeferredStartupTask('queued-running')).toBe(true)
    expect(getDeferredStartupTask('queued-running')?.state()).toBe('cancelled')
    h.flushRuns()
    expect(ran).toEqual([])
  })

  it('cancelAllDeferredStartupTasks cancels pending and queued-running tasks before quit', () => {
    const h = harness()
    const ran: string[] = []
    deferUntilRendererHydrated('pending-on-quit', () => ran.push('pending'), {
      fallbackMs: 100,
      setTimer: h.setTimer,
      clearTimer: h.clearTimer,
      scheduleRun: h.scheduleRun
    })
    deferUntilRendererHydrated('queued-on-quit', () => ran.push('queued'), {
      fallbackMs: 100,
      setTimer: h.setTimer,
      clearTimer: h.clearTimer,
      scheduleRun: h.scheduleRun
    })
    expect(triggerDeferredStartupTaskNow('queued-on-quit')).toBe(true)
    expect(getDeferredStartupTask('queued-on-quit')?.state()).toBe('running')
    expect(getDeferredStartupTask('pending-on-quit')?.state()).toBe('pending')
    expect(cancelAllDeferredStartupTasks()).toBe(2)
    expect(getDeferredStartupTask('queued-on-quit')).toBeUndefined()
    expect(getDeferredStartupTask('pending-on-quit')).toBeUndefined()
    h.flushRuns()
    expect(ran).toEqual([])
  })

  it('waits for composer time-to-type rather than hydration and runs once off tick', () => {
    const h = harness()
    const events: string[] = []
    deferUntilComposerTimeToType('composer-task', () => events.push('run'), {
      fallbackMs: 100,
      onTrigger: (trigger) => events.push(`trigger:${trigger}`),
      setTimer: h.setTimer,
      clearTimer: h.clearTimer,
      scheduleRun: h.scheduleRun
    })
    notifyRendererStartupHydrated()
    expect(events).toEqual([])
    expect(getDeferredStartupTask('composer-task')?.state()).toBe('pending')
    notifyComposerTimeToTypeReached()
    expect(events).toEqual([])
    expect(h.runs).toHaveLength(1)
    notifyComposerTimeToTypeReached()
    h.fireTimers()
    h.flushRuns()
    expect(events).toEqual(['trigger:composer', 'run'])
    expect(getDeferredStartupTask('composer-task')?.state()).toBe('completed')
  })

  it('falls back when composer time-to-type never arrives', () => {
    const h = harness()
    const events: string[] = []
    deferUntilComposerTimeToType('composer-fallback', () => events.push('run'), {
      fallbackMs: 100,
      onTrigger: (trigger) => events.push(`trigger:${trigger}`),
      setTimer: h.setTimer,
      clearTimer: h.clearTimer,
      scheduleRun: h.scheduleRun
    })
    h.fireTimers()
    h.flushRuns()
    expect(events).toEqual(['trigger:fallback', 'run'])
    expect(getDeferredStartupTask('composer-fallback')?.state()).toBe('completed')
  })

  it('re-registering a composer task cancels the pending one and cancelAll clears queued runs', () => {
    const h = harness()
    const events: string[] = []
    deferUntilComposerTimeToType('replaceable', () => events.push('first'), {
      fallbackMs: 100,
      setTimer: h.setTimer,
      clearTimer: h.clearTimer,
      scheduleRun: h.scheduleRun
    })
    deferUntilComposerTimeToType('replaceable', () => events.push('second'), {
      fallbackMs: 100,
      setTimer: h.setTimer,
      clearTimer: h.clearTimer,
      scheduleRun: h.scheduleRun
    })
    notifyComposerTimeToTypeReached()
    expect(getDeferredStartupTask('replaceable')?.state()).toBe('running')
    expect(cancelAllDeferredStartupTasks()).toBe(1)
    h.flushRuns()
    expect(events).toEqual([])
    expect(getDeferredStartupTask('replaceable')).toBeUndefined()
  })
})
