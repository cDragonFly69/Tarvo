import { z } from 'zod'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import type {
  CcSwitchModelCatalogRequest,
  CcSwitchRoute,
  CcSwitchRouteBinding
} from '../../shared/cc-switch/cc-switch-types'
import { isCcSwitchRouteBinding } from '../../shared/cc-switch/cc-switch-types'
import { FOREIGN_SQLITE_READER_ENTRY_FILENAME } from '../foreign-sqlite-readers/foreign-sqlite-reader-entry-path'
import type {
  CcSwitchReaderRequest,
  ForeignSqliteReaderResponse
} from '../foreign-sqlite-readers/foreign-sqlite-reader-protocol'
import {
  currentWorkerEntryLayout,
  resolveWorkerThreadEntryPath
} from '../worker-threads/worker-thread-entry-path'
import { WorkerThreadRequestQueue } from '../worker-threads/worker-thread-request-queue'
import { spawnWorkerThread } from '../worker-threads/worker-thread-spawn'
import type { WorkerThreadFactory } from '../worker-threads/worker-thread-transport'

const READ_TIMEOUT_MS = 10_000
const IDLE_TEARDOWN_MS = 30_000
const MAX_QUEUED_READS = 8
const MAX_CONSECUTIVE_DEATHS = 2
const catalogSourceSchema = lazyZodSchema(() =>
  z.strictObject({
    app: z.enum(['claude', 'codex']),
    protocol: z.enum(['anthropic', 'responses', 'chat-completions', 'gemini']),
    baseURL: z.url().max(2048),
    key: z.string().min(1).max(4096),
    bearer: z.boolean(),
    customHeaders: z.record(z.string(), z.string()).optional(),
    identity: z.string().regex(/^[a-f0-9]{64}$/)
  })
)

export type CcSwitchModelCatalogSource = z.infer<typeof catalogSourceSchema>

const createWorker: WorkerThreadFactory = () =>
  spawnWorkerThread(
    resolveWorkerThreadEntryPath(
      currentWorkerEntryLayout(__dirname),
      FOREIGN_SQLITE_READER_ENTRY_FILENAME
    ),
    { name: 'tavro-foreign-sqlite-reader' }
  )

/** Bind on the execution host's reader thread; a failed read must prevent session creation. */
export class CcSwitchRouteWorkerClient {
  private readonly queue: WorkerThreadRequestQueue<
    CcSwitchReaderRequest,
    ForeignSqliteReaderResponse
  >

  constructor(workerFactory: WorkerThreadFactory = createWorker) {
    this.queue = new WorkerThreadRequestQueue({
      factory: workerFactory,
      idleTeardownMs: IDLE_TEARDOWN_MS,
      maxConsecutiveDeaths: MAX_CONSECUTIVE_DEATHS,
      queueCap: {
        maxQueuedCalls: MAX_QUEUED_READS,
        describeFull: () => 'CC Switch route reader queue is full.'
      },
      // SQLite can still be retiring after a timeout; do not overlap another reader with it.
      awaitRetirement: true,
      createUnavailableError: (message) =>
        new Error(`CC Switch route reader unavailable: ${message}`),
      describeTimeout: (ms) => `CC Switch route reader timed out after ${ms}ms.`,
      describeExit: (code) => `CC Switch route reader exited with code ${code}.`,
      describeCrashLoop: (error) => `CC Switch route reader crashed repeatedly: ${error}`,
      onUnavailable: (error) => console.warn('[cc-switch] Route reader unavailable:', error)
    })
  }

  async bind(route: CcSwitchRoute, dbPath?: string): Promise<CcSwitchRouteBinding> {
    const response = await this.queue.dispatch(
      (id) => ({ id, kind: 'ccSwitchRouteBinding', route: { ...route }, dbPath }),
      READ_TIMEOUT_MS
    )
    if (!response.ok) {
      throw new Error(response.error)
    }
    const binding = response.value
    if (
      !isCcSwitchRouteBinding(binding, route.app) ||
      binding.route.providerId !== route.providerId ||
      binding.route.model !== route.model ||
      binding.route.effort !== route.effort
    ) {
      throw new Error('CC Switch route reader returned an invalid binding.')
    }
    return binding
  }

  async dispose(): Promise<void> {
    this.queue.dispose()
    await this.queue.retired()
  }

  async modelCatalogSource(
    source: Pick<CcSwitchModelCatalogRequest, 'app' | 'providerId'>,
    dbPath?: string
  ): Promise<CcSwitchModelCatalogSource> {
    const response = await this.queue.dispatch(
      (id) => ({
        id,
        kind: 'ccSwitchModelCatalogSource',
        source: { app: source.app, providerId: source.providerId },
        dbPath
      }),
      READ_TIMEOUT_MS
    )
    if (!response.ok) {
      throw new Error(response.error)
    }
    const result = catalogSourceSchema.safeParse(response.value)
    if (!result.success || result.data.app !== source.app) {
      throw new Error('CC Switch reader returned an invalid model catalog source.')
    }
    return result.data
  }
}

let sharedClient: CcSwitchRouteWorkerClient | undefined

export function bindCcSwitchCliRouteOffMain(route: CcSwitchRoute): Promise<CcSwitchRouteBinding> {
  sharedClient ??= new CcSwitchRouteWorkerClient()
  return sharedClient.bind(route)
}

/** The API credential stays between the reader thread and main; only models reach the UI. */
export function readCcSwitchModelCatalogSourceOffMain(
  source: Pick<CcSwitchModelCatalogRequest, 'app' | 'providerId'>
): Promise<CcSwitchModelCatalogSource> {
  sharedClient ??= new CcSwitchRouteWorkerClient()
  return sharedClient.modelCatalogSource(source)
}
