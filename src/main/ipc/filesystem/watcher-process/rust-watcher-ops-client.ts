import { RustNdjsonWorker } from '../../../rust-runtime/rust-ndjson-worker'
import type {
  WatcherProcessEvent,
  WatcherProcessSubscribeOptions
} from './parcel-watcher-process-protocol'

type RawWatcherEventInput = {
  type: 'create' | 'update' | 'delete'
  path: string
}

type WatcherRequestPayload =
  | {
      op: 'prepare_subscription'
      subscriptionId: number
      requestedRoot: string
      opts: WatcherProcessSubscribeOptions
      ignore_dirs?: string[]
      homes?: string[]
      platform?: string
    }
  | {
      op: 'prepare_events'
      subscriptionId?: number
      requestedRoot?: string
      canonicalRoot?: string
      platform?: string
      events: RawWatcherEventInput[]
      includeDirectoryMetadata: boolean
      maxEventsPerBatch?: number
    }
  | {
      op: 'drop_subscription'
      subscriptionId: number
    }
  | {
      op: 'directory_identity'
      path: string
    }

type WatcherResponsePayload = {
  ok?: boolean
  error?: string
  watchRoot?: string
  opts?: WatcherProcessSubscribeOptions
  overflow?: boolean
  events?: WatcherProcessEvent[]
  identity?: string | null
}

let sharedWorker: RustNdjsonWorker<WatcherRequestPayload, WatcherResponsePayload> | null = null

function getWatcherWorker(): RustNdjsonWorker<WatcherRequestPayload, WatcherResponsePayload> {
  if (!sharedWorker) {
    sharedWorker = new RustNdjsonWorker<WatcherRequestPayload, WatcherResponsePayload>({
      subcommand: 'workspace-watcher-ops'
    })
  }
  return sharedWorker
}

export function createRustWatcherOpsClient(executable?: string) {
  const worker = executable
    ? new RustNdjsonWorker<WatcherRequestPayload, WatcherResponsePayload>({
        subcommand: 'workspace-watcher-ops',
        executable
      })
    : getWatcherWorker()

  return {
    async prepareSubscription(params: {
      subscriptionId: number
      requestedRoot: string
      opts: WatcherProcessSubscribeOptions
      ignoreDirs?: string[]
      homes?: string[]
      platform?: NodeJS.Platform
    }): Promise<{ watchRoot: string; opts: WatcherProcessSubscribeOptions }> {
      const response = await worker.request({
        op: 'prepare_subscription',
        subscriptionId: params.subscriptionId,
        requestedRoot: params.requestedRoot,
        opts: params.opts,
        ignore_dirs: params.ignoreDirs,
        homes: params.homes,
        platform: params.platform ?? process.platform
      })
      return {
        watchRoot: response.watchRoot ?? params.requestedRoot,
        opts: response.opts ?? params.opts
      }
    },

    async prepareEvents(params: {
      subscriptionId?: number
      requestedRoot?: string
      canonicalRoot?: string
      platform?: NodeJS.Platform
      events: readonly RawWatcherEventInput[]
      includeDirectoryMetadata: boolean
      maxEventsPerBatch?: number
    }): Promise<{ overflow: boolean; events: WatcherProcessEvent[] }> {
      const response = await worker.request({
        op: 'prepare_events',
        subscriptionId: params.subscriptionId,
        requestedRoot: params.requestedRoot,
        canonicalRoot: params.canonicalRoot,
        platform: params.platform ?? process.platform,
        events: [...params.events],
        includeDirectoryMetadata: params.includeDirectoryMetadata,
        maxEventsPerBatch: params.maxEventsPerBatch
      })
      return {
        overflow: response.overflow === true,
        events: response.events ?? []
      }
    },

    async dropSubscription(subscriptionId: number): Promise<void> {
      await worker.request({
        op: 'drop_subscription',
        subscriptionId
      })
    },

    async directoryIdentity(path: string): Promise<string | null> {
      const response = await worker.request({
        op: 'directory_identity',
        path
      })
      return response.identity ?? null
    },

    dispose(): void {
      if (executable) {
        worker.dispose()
      }
    }
  }
}

export function disposeRustWatcherOpsWorker(): void {
  sharedWorker?.dispose()
  sharedWorker = null
}
