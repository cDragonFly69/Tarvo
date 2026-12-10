import { EventEmitter } from 'node:events'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { WorkerThreadRequestQueue } from './worker-thread-request-queue'
import type { WorkerRequestTransport } from './worker-thread-transport'

type FakeRequest = { id: number; label: string }
type FakeResponse = { id: number; ok: true; value: string }

function createFakeWorker(options: {
  resolveTerminate?: () => Promise<number>
}): WorkerRequestTransport & { finishTerminate?: () => void } {
  const emitter = new EventEmitter()
  let finishTerminate: (() => void) | undefined
  const worker: WorkerRequestTransport & { finishTerminate?: () => void } = {
    unref: () => undefined,
    on: (...args: Parameters<WorkerRequestTransport['on']>) =>
      emitter.on(...(args as [string, (...a: unknown[]) => void])),
    off: (...args: Parameters<WorkerRequestTransport['off']>) =>
      emitter.off(...(args as [string, (...a: unknown[]) => void])),
    removeAllListeners: () => emitter.removeAllListeners(),
    postMessage: (value: unknown) => {
      const request = value as FakeRequest
      queueMicrotask(() => {
        emitter.emit('message', {
          id: request.id,
          ok: true,
          value: request.label
        } satisfies FakeResponse)
      })
    },
    terminate: () => {
      if (options.resolveTerminate) {
        return options.resolveTerminate()
      }
      return new Promise<number>((resolve) => {
        finishTerminate = () => {
          emitter.emit('exit', 0)
          resolve(0)
        }
        worker.finishTerminate = finishTerminate
      })
    }
  }
  return worker
}

describe('WorkerThreadRequestQueue awaitRetirement', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('waits for a retiring idle worker to exit before spawning a replacement', async () => {
    vi.useFakeTimers()
    const workers: (WorkerRequestTransport & { finishTerminate?: () => void })[] = []
    const queue = new WorkerThreadRequestQueue<FakeRequest, FakeResponse>({
      factory: () => {
        const worker = createFakeWorker({})
        workers.push(worker)
        return worker
      },
      idleTeardownMs: 1_000,
      maxConsecutiveDeaths: 2,
      awaitRetirement: true,
      createUnavailableError: (message) => new Error(`unavailable: ${message}`),
      describeTimeout: (ms) => `timeout ${ms}`,
      describeExit: (code) => `exit ${code}`,
      describeCrashLoop: (error) => `crash ${error}`,
      onUnavailable: () => undefined
    })

    try {
      await expect(queue.dispatch((id) => ({ id, label: 'first' }), 5_000)).resolves.toEqual({
        id: 1,
        ok: true,
        value: 'first'
      })
      expect(workers).toHaveLength(1)

      // Trigger idle teardown so the first worker enters retirement.
      vi.advanceTimersByTime(1_000)
      expect(queue.isRetiring).toBe(true)

      // Dispatch two concurrent requests while the first worker is still retiring.
      const second = queue.dispatch((id) => ({ id, label: 'second' }), 5_000)
      const third = queue.dispatch((id) => ({ id, label: 'third' }), 5_000)
      expect(workers).toHaveLength(1)

      // Complete retirement; both queued requests should succeed on the replacement worker.
      workers[0]!.finishTerminate?.()
      await expect(second).resolves.toEqual({ id: 2, ok: true, value: 'second' })
      await expect(third).resolves.toEqual({ id: 3, ok: true, value: 'third' })
      expect(workers).toHaveLength(2)
    } finally {
      queue.dispose()
    }
  })

  it('fails queued requests if a retiring worker never exits before timeoutMs', async () => {
    vi.useFakeTimers()
    const neverExits = new Promise<number>(() => {})
    const queue = new WorkerThreadRequestQueue<FakeRequest, FakeResponse>({
      factory: () => createFakeWorker({ resolveTerminate: () => neverExits }),
      idleTeardownMs: 1_000,
      maxConsecutiveDeaths: 2,
      awaitRetirement: true,
      createUnavailableError: (message) => new Error(`unavailable: ${message}`),
      describeTimeout: (ms) => `timeout ${ms}`,
      describeExit: (code) => `exit ${code}`,
      describeCrashLoop: (error) => `crash ${error}`,
      onUnavailable: () => undefined
    })

    try {
      await expect(queue.dispatch((id) => ({ id, label: 'first' }), 2_000)).resolves.toEqual({
        id: 1,
        ok: true,
        value: 'first'
      })

      vi.advanceTimersByTime(1_000)
      expect(queue.isRetiring).toBe(true)

      const stuck = queue.dispatch((id) => ({ id, label: 'stuck' }), 2_000)
      const rejection = expect(stuck).rejects.toThrow('unavailable: previous worker still exiting')
      await vi.advanceTimersByTimeAsync(2_000)
      await rejection
    } finally {
      queue.dispose()
    }
  })
})
