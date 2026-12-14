import { mkdtemp, rmdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import type { Event as WatcherEvent } from '@parcel/watcher'
import type { FsChangedPayload } from '../../../../shared/file-watch/filesystem-change-event'
import type { subscribeViaWatcherProcess } from '../watcher-process/parcel-watcher-process'
import { registerFilesystemWatcherHandlers } from './filesystem-watcher-handlers'
import { closeAllWatchers } from './filesystem-watcher-shutdown'

const { handle, subscribe } = vi.hoisted(() => ({
  handle:
    vi.fn<
      (channel: string, handler: (event: unknown, args: unknown) => Promise<unknown>) => void
    >(),
  subscribe: vi.fn<typeof subscribeViaWatcherProcess>()
}))
vi.mock('electron', () => ({ ipcMain: { handle } }))
vi.mock('../watcher-process/parcel-watcher-process', () => ({
  subscribeViaWatcherProcess: subscribe,
  disposeWatcherProcess: vi.fn()
}))

afterEach(async () => {
  vi.useRealTimers()
  await closeAllWatchers()
  vi.clearAllMocks()
})

const cases: { name: string; inputs: WatcherEvent['type'][]; outputs: WatcherEvent['type'][] }[] = [
  {
    name: 'an existing path removed after replacement',
    inputs: ['delete', 'create', 'delete'],
    outputs: ['delete']
  },
  { name: 'a transient new path', inputs: ['create', 'delete'], outputs: [] },
  {
    name: 'an existing path replaced once',
    inputs: ['delete', 'create'],
    outputs: ['delete', 'create']
  },
  {
    name: 'an existing path updated immediately after replacement',
    inputs: ['delete', 'create', 'update'],
    outputs: ['delete', 'create']
  },
  {
    name: 'an updated replacement removed within the window',
    inputs: ['delete', 'create', 'update', 'delete'],
    outputs: ['delete']
  },
  {
    name: 'an ordinary update without replacement',
    inputs: ['update'],
    outputs: ['update']
  },
  {
    name: 'an existing path replaced twice',
    inputs: ['delete', 'create', 'delete', 'create'],
    outputs: ['delete', 'create']
  }
]

it.each(cases)(
  'preserves the net change for $name across native callbacks in one batch',
  async ({ inputs, outputs }) => {
    const root = await mkdtemp(join(tmpdir(), 'tavro-watch-batch-'))
    try {
      registerFilesystemWatcherHandlers()
      const watch = handle.mock.calls.find(([channel]) => channel === 'fs:watchWorktree')![1]
      subscribe.mockResolvedValue({ unsubscribe: vi.fn(async () => undefined) })
      const changed = Promise.withResolvers<FsChangedPayload>()
      const sender = {
        id: 53,
        isDestroyed: () => false,
        on: vi.fn(),
        removeListener: vi.fn(),
        send(channel: string, payload: FsChangedPayload) {
          if (channel === 'fs:changed') {
            changed.resolve(payload)
          }
        }
      }
      await watch({ sender }, { worktreePath: root })
      const nativeCallback = subscribe.mock.calls[0]![1]
      const path = join(root, 'entry')
      vi.useFakeTimers()
      for (const type of inputs) {
        nativeCallback(null, [{ type, path }])
      }
      await vi.runOnlyPendingTimersAsync()
      const payload = await changed.promise
      expect(relative(root, payload.worktreePath)).toBe('')
      expect(
        payload.events.map(({ absolutePath, kind }) => [relative(root, absolutePath), kind])
      ).toEqual(outputs.map((kind) => ['entry', kind]))
    } finally {
      await rmdir(root)
    }
  }
)
