import type {
  WorkerRequestTransport,
  WorkerThreadFactory
} from '../../worker-threads/worker-thread-transport'
import { removeStaleDurableWriteTempFiles } from '../../filesystem/durable-file-write'
import type { UsageScanWorkerRequest } from './usage-scan-worker-protocol'
import { usageSourceCachePath } from '../cache/usage-source-cache-file'
import { join } from 'node:path'
import { ANTIGRAVITY_CACHE_FILE_NAME } from '../../antigravity-usage/antigravity-usage-cache'

export function createUsageScanWorkerTransport(
  factory: WorkerThreadFactory
): WorkerRequestTransport {
  const worker = factory()
  if (!('threadId' in worker) || typeof worker.threadId !== 'number' || worker.threadId < 1) {
    return worker
  }
  const owner = String(worker.threadId)
  const cachePaths = new Set<string>()
  return {
    on: (...args) => worker.on(...args),
    off: (...args) => worker.off(...args),
    removeAllListeners: () => worker.removeAllListeners(),
    unref: () => worker.unref(),
    postMessage: (request: UsageScanWorkerRequest, transferList) => {
      cachePaths.add(
        request.operation === 'antigravityScan'
          ? join(request.userDataPath, ANTIGRAVITY_CACHE_FILE_NAME)
          : request.operation === 'scan'
            ? request.sourceCache.path
            : usageSourceCachePath(request.cacheFile)
      )
      worker.postMessage(request, transferList)
    },
    terminate: async () => {
      const code = await worker.terminate()
      // Only this exited worker's files are safe to reclaim while its replacement is running.
      await Promise.all(
        [...cachePaths].map((path) =>
          removeStaleDurableWriteTempFiles(path, { retiredOwner: owner })
        )
      )
      return code
    }
  }
}
