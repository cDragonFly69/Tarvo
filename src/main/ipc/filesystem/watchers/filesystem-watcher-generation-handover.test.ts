import { EventEmitter } from 'node:events'
import { mkdtemp, rmdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import type { FsChangedPayload } from '../../../../shared/file-watch/filesystem-change-event'
import type { subscribeViaWatcherProcess } from '../watcher-process/parcel-watcher-process'
import { WatcherProcessFailure } from '../watcher-process/parcel-watcher-process-failure'
import { registerFilesystemWatcherHandlers } from './filesystem-watcher-handlers'
import { watcherLifecycleState } from './filesystem-watcher-lifecycle-state'
import { localWatchResultFor } from './filesystem-watcher-local-subscription'
import { getLocalWatcherRoot } from './filesystem-watcher-paths'
import { closeAllWatchers } from './filesystem-watcher-shutdown'

const { handle, subscribe } = vi.hoisted(() => ({
  handle: vi.fn<(channel: string, handler: (event: unknown, args: unknown) => unknown) => void>(),
  subscribe: vi.fn<typeof subscribeViaWatcherProcess>()
}))

vi.mock('electron', () => ({ ipcMain: { handle } }))
vi.mock('../watcher-process/parcel-watcher-process', () => ({
  subscribeViaWatcherProcess: subscribe,
  disposeWatcherProcess: vi.fn()
}))

function renderer(id: number) {
  const events = new EventEmitter()
  let destroyed = false
  return Object.assign(events, {
    id,
    isDestroyed: () => destroyed,
    send: vi.fn<(channel: string, payload: FsChangedPayload) => void>(),
    retire() {
      destroyed = true
      events.emit('destroyed')
    }
  })
}

afterEach(() => {
  vi.useRealTimers()
  handle.mockReset()
  subscribe.mockReset()
})

it.each(['terminal error', 'crash-fuse failure'])(
  'a retired same-path watcher cannot evict its replacement on a late %s',
  async (failure) => {
    const root = await mkdtemp(join(tmpdir(), 'tavro-watch-generation-'))
    const { key: rootKey, path: rootPath } = getLocalWatcherRoot(root)
    const enteredClose = Promise.withResolvers<void>()
    const detached = Promise.withResolvers<void>()
    const physicalExit = Promise.withResolvers<void>()
    const unsubscribeOld = vi.fn(() => {
      enteredClose.resolve()
      return detached.promise
    })
    const unsubscribeNew = vi.fn(async () => {})
    const oldRenderer = renderer(61)
    const newRenderer = renderer(62)
    try {
      registerFilesystemWatcherHandlers()
      const watch = handle.mock.calls.find(([name]) => name === 'fs:watchWorktree')?.[1]
      if (!watch) {
        throw new Error('Watcher handler was not registered')
      }
      subscribe
        .mockResolvedValueOnce({ unsubscribe: unsubscribeOld })
        .mockResolvedValueOnce({ unsubscribe: unsubscribeNew })
      expect(await watch({ sender: oldRenderer }, { worktreePath: root })).toBe('watching')
      const obsolete = subscribe.mock.calls[0]?.[1]
      if (!obsolete) {
        throw new Error('No initial watcher callback was installed')
      }
      const error =
        failure === 'crash-fuse failure'
          ? new WatcherProcessFailure(
              'Synthetic delayed fuse',
              'supervisor',
              'supervisor_crash_fuse',
              physicalExit.promise
            )
          : new Error('Synthetic delayed terminal error')
      // The host backend reports terminal errors only after its own asynchronous retirement.
      const delivered = detached.promise.then(() => obsolete(error, []))

      oldRenderer.retire()
      await enteredClose.promise
      expect(await watch({ sender: newRenderer }, { worktreePath: root })).toBe('watching')
      const live = subscribe.mock.calls[1]?.[1]
      if (!live) {
        throw new Error('No replacement watcher callback was installed')
      }
      expect(localWatchResultFor(root, newRenderer.id)).toBe('watching')

      detached.resolve()
      await delivered
      expect(localWatchResultFor(root, newRenderer.id)).toBe('watching')
      expect(localWatchResultFor(root, oldRenderer.id)).toBe('unavailable')
      expect(unsubscribeNew).not.toHaveBeenCalled()
      if (failure === 'crash-fuse failure') {
        // A stale logical owner is not permission to discard outstanding physical teardown proof.
        expect(watcherLifecycleState.failedLocalUnsubscribes.get(rootKey)).toBe(error)
        physicalExit.resolve()
        await physicalExit.promise
        expect(watcherLifecycleState.failedLocalUnsubscribes.has(rootKey)).toBe(false)
      }

      vi.useFakeTimers({ now: 1_000 })
      const absolutePath = join(rootPath, 'synthetic-change')
      live(null, [{ type: 'delete', path: absolutePath }])
      await vi.advanceTimersByTimeAsync(5 * 60_000)
      expect(newRenderer.send).toHaveBeenCalledExactlyOnceWith('fs:changed', {
        worktreePath: rootPath,
        events: [{ kind: 'delete', absolutePath }]
      })
      expect(oldRenderer.send).not.toHaveBeenCalled()
      expect(subscribe).toHaveBeenCalledTimes(2)

      await closeAllWatchers()
      expect(unsubscribeNew).toHaveBeenCalledTimes(1)
      expect(localWatchResultFor(root, newRenderer.id)).toBe('unavailable')
    } finally {
      detached.resolve()
      physicalExit.resolve()
      try {
        await closeAllWatchers()
      } finally {
        await rmdir(root)
      }
    }
  }
)
