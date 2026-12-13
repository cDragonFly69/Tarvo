import type { Event as ParcelWatcherEvent, Event as WatcherEvent } from '@parcel/watcher'
import { MAX_BATCHED_WATCHER_EVENTS } from '../../watchers/filesystem-watcher-event-batch'
import { createRustWatcherOpsClient } from '../rust-watcher-ops-client'
import type {
  WatcherProcessDeliveryOptions,
  WatcherProcessEvent
} from '../parcel-watcher-process-protocol'

// FSEvents MustScanSubDirs: events were dropped but the native stream keeps running.
export function isParcelWatcherRescanRequiredError(error: Error): boolean {
  return error.message.endsWith('File system must be re-scanned.')
}

export type WatcherProcessEventDeliveryQueue = {
  enqueue(events: readonly WatcherEvent[]): void
  /** Replace pending paths with one overflow; the subscription stays live. */
  overflow(): void
  flush(): Promise<void>
  close(): void
}

export async function prepareWatcherProcessEvents(
  events: readonly WatcherEvent[],
  delivery: WatcherProcessDeliveryOptions | undefined,
  signal?: AbortSignal
): Promise<WatcherProcessEvent[] | null> {
  signal?.throwIfAborted()
  if (delivery?.maxEventsPerBatch !== undefined && events.length > delivery.maxEventsPerBatch) {
    return null
  }
  if (delivery?.includeDirectoryMetadata !== true) {
    return events.map((event) => ({ type: event.type, path: event.path }))
  }
  const result = await createRustWatcherOpsClient().prepareEvents({
    events: events.map((event) => ({ type: event.type, path: event.path })),
    includeDirectoryMetadata: true,
    maxEventsPerBatch: delivery.maxEventsPerBatch
  })
  signal?.throwIfAborted()
  return result.overflow ? null : result.events
}

/** Keep at most one active and one bounded pending batch per subscription. */
export function createWatcherProcessEventDeliveryQueue(
  delivery: WatcherProcessDeliveryOptions | undefined,
  deliver: (events: WatcherProcessEvent[] | null) => Promise<void>,
  onError: (error: unknown) => void
): WatcherProcessEventDeliveryQueue {
  const eventLimit = delivery?.maxEventsPerBatch ?? MAX_BATCHED_WATCHER_EVENTS
  const controller = new AbortController()
  let active = true
  let draining = false
  let pendingOverflow = false
  let pendingEvents: ParcelWatcherEvent[] = []
  let flushCompletion: ReturnType<typeof Promise.withResolvers<void>> | undefined

  const finishFlush = (): void => {
    flushCompletion?.resolve()
    flushCompletion = undefined
  }

  const drain = async (): Promise<void> => {
    if (!active || draining) {
      return
    }
    draining = true
    try {
      while (active && (pendingOverflow || pendingEvents.length > 0)) {
        const overflowed = pendingOverflow
        const events = pendingEvents
        pendingOverflow = false
        pendingEvents = []
        if (overflowed) {
          await deliver(null)
          continue
        }
        const prepared = await prepareWatcherProcessEvents(events, delivery, controller.signal)
        if (active) {
          await deliver(prepared)
        }
      }
    } catch (error) {
      if (active) {
        onError(error)
      }
    } finally {
      draining = false
      if (active && (pendingOverflow || pendingEvents.length > 0)) {
        void drain()
      } else {
        finishFlush()
      }
    }
  }

  const overflow = (): void => {
    if (!active) {
      return
    }
    pendingEvents = []
    pendingOverflow = true
    void drain()
  }

  return {
    enqueue(events): void {
      if (!active || events.length === 0 || pendingOverflow) {
        return
      }
      if (events.length > eventLimit || pendingEvents.length + events.length > eventLimit) {
        overflow()
        return
      }
      for (const event of events) {
        pendingEvents.push(event)
      }
      void drain()
    },
    overflow,
    flush(): Promise<void> {
      if (!active || !draining) {
        return Promise.resolve()
      }
      flushCompletion ??= Promise.withResolvers<void>()
      return flushCompletion.promise
    },
    close(): void {
      active = false
      controller.abort()
      pendingEvents = []
      pendingOverflow = false
      finishFlush()
    }
  }
}
