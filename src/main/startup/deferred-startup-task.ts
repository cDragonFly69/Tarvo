import { onRendererStartupHydrated } from './renderer-startup-hydration'

export type DeferredStartupTaskState = 'idle' | 'pending' | 'running' | 'completed' | 'cancelled'
export type DeferredStartupTrigger = 'hydration' | 'fallback' | 'immediate'

type TimerHandle = ReturnType<typeof setTimeout>

export type DeferredStartupTaskOptions = {
  name: string
  fallbackMs: number
  run: () => void
  onTrigger?: (trigger: DeferredStartupTrigger) => void
  onError?: (error: unknown) => void
  setTimer?: (callback: () => void, ms: number) => TimerHandle
  clearTimer?: (handle: TimerHandle) => void
  scheduleRun?: (run: () => void) => void
  subscribeHydration?: (listener: () => void) => () => void
}

export type DeferredStartupTask = {
  readonly name: string
  readonly fallbackMs: number
  state(): DeferredStartupTaskState
  start(): void
  markRendererHydrated(): void
  runNow(): boolean
  cancel(): void
}

function defaultScheduleRun(run: () => void): void {
  setImmediate(run)
}

export function createDeferredStartupTask(
  options: DeferredStartupTaskOptions
): DeferredStartupTask {
  const setTimer = options.setTimer ?? ((callback, ms) => setTimeout(callback, ms))
  const clearTimer = options.clearTimer ?? ((handle) => clearTimeout(handle))
  const scheduleRun = options.scheduleRun ?? defaultScheduleRun
  const subscribeHydration = options.subscribeHydration ?? onRendererStartupHydrated
  let state: DeferredStartupTaskState = 'idle'
  let timer: TimerHandle | undefined
  let unsubscribe: (() => void) | undefined

  const clearPending = (): void => {
    if (timer !== undefined) {
      clearTimer(timer)
      timer = undefined
    }
    unsubscribe?.()
    unsubscribe = undefined
  }

  const settle = (trigger: DeferredStartupTrigger): boolean => {
    if (state !== 'pending' && state !== 'idle') {
      return false
    }
    clearPending()
    state = 'running'
    scheduleRun(() => {
      if (state !== 'running') {
        return
      }
      try {
        options.onTrigger?.(trigger)
        options.run()
      } catch (error) {
        if (options.onError) {
          options.onError(error)
        } else {
          console.warn(`[startup] deferred task ${options.name} failed`, error)
        }
      } finally {
        state = 'completed'
      }
    })
    return true
  }

  return {
    name: options.name,
    fallbackMs: options.fallbackMs,
    state: () => state,
    start() {
      if (state !== 'idle') {
        return
      }
      state = 'pending'
      unsubscribe = subscribeHydration(() => {
        settle('hydration')
      })
      if (state !== 'pending') {
        return
      }
      timer = setTimer(() => {
        if (state === 'pending') {
          settle('fallback')
        }
      }, options.fallbackMs)
      const unref = (timer as { unref?: () => void } | undefined)?.unref
      if (typeof unref === 'function') {
        unref.call(timer)
      }
    },
    markRendererHydrated() {
      settle('hydration')
    },
    runNow() {
      return settle('immediate')
    },
    cancel() {
      if (state === 'pending' || state === 'idle' || state === 'running') {
        clearPending()
        state = 'cancelled'
      }
    }
  }
}

const registeredTasks = new Map<string, DeferredStartupTask>()

export function registerDeferredStartupTask(task: DeferredStartupTask): DeferredStartupTask {
  registeredTasks.set(task.name, task)
  return task
}

export function getDeferredStartupTask(name: string): DeferredStartupTask | undefined {
  return registeredTasks.get(name)
}

export function triggerDeferredStartupTaskNow(name: string): boolean {
  const task = registeredTasks.get(name)
  return task?.runNow() ?? false
}

export function cancelDeferredStartupTask(name: string): boolean {
  const task = registeredTasks.get(name)
  if (!task) {
    return false
  }
  const state = task.state()
  if (state === 'completed' || state === 'cancelled') {
    return false
  }
  task.cancel()
  return true
}

/** Cancels every registered deferred task, including callbacks already queued for the next turn. */
export function cancelAllDeferredStartupTasks(): number {
  let cancelled = 0
  for (const task of registeredTasks.values()) {
    const state = task.state()
    if (state === 'completed' || state === 'cancelled') {
      task.cancel()
      continue
    }
    task.cancel()
    cancelled += 1
  }
  registeredTasks.clear()
  return cancelled
}

export function resetDeferredStartupRegistryForTests(): void {
  cancelAllDeferredStartupTasks()
}

/** Schedules non-first-screen work after renderer hydration, with a bounded fallback timer. */
export function deferUntilRendererHydrated(
  name: string,
  run: () => void,
  options: Omit<DeferredStartupTaskOptions, 'name' | 'run'>
): DeferredStartupTask {
  const task = registerDeferredStartupTask(createDeferredStartupTask({ ...options, name, run }))
  task.start()
  return task
}
