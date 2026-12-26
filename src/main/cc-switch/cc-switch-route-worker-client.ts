import { z } from 'zod'
import { CcSwitchRouteStampCache, resolvedCcSwitchDbPath } from './cc-switch-route-stamp-cache'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import type {
  CcSwitchApp,
  CcSwitchProvider,
  CcSwitchModelCatalogRequest,
  CcSwitchRoute,
  CcSwitchRouteBinding
} from '../../shared/cc-switch/cc-switch-types'
import { antigravityGatewayAccountId } from '../../shared/cc-switch/cc-switch-subscriptions'
import { isCcSwitchRouteBinding } from '../../shared/cc-switch/cc-switch-types'
import { resolveAntigravityGatewaySelection } from './cc-switch-cliproxy-gateway'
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
import {
  ccSwitchProvidersSchema,
  ccSwitchResolvedProviderSchema,
  ccSwitchSelectionSchema
} from './cc-switch-reader-result'
import type { ResolvedCcSwitchCliProvider, ResolvedCcSwitchProvider } from './cc-switch-provider'

const READ_TIMEOUT_MS = 10_000
const IDLE_TEARDOWN_MS = 120_000
const MAX_QUEUED_READS = 8
const MAX_CONSECUTIVE_DEATHS = 2
const catalogSourceSchema = lazyZodSchema(() =>
  z.strictObject({
    app: z.enum(['claude', 'codex', 'antigravity', 'dsh']),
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
  private readonly cache = new CcSwitchRouteStampCache()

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

  invalidateCache(): void {
    this.cache.clear()
  }

  private cachedRead<T>(
    cacheKey: string,
    dbPath: string | undefined,
    loader: () => Promise<T>
  ): Promise<T> {
    return this.cache.read(cacheKey, dbPath, loader)
  }

  async bind(route: CcSwitchRoute, dbPath?: string): Promise<CcSwitchRouteBinding> {
    const key = JSON.stringify(['bind', resolvedCcSwitchDbPath(dbPath), route])
    return this.cachedRead(key, dbPath, async () => {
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
    })
  }

  async dispose(): Promise<void> {
    this.cache.clear()
    this.queue.dispose()
    await this.queue.retired()
  }

  private async read(build: (id: number) => CcSwitchReaderRequest): Promise<unknown> {
    const response = await this.queue.dispatch(build, READ_TIMEOUT_MS)
    if (!response.ok) {
      throw new Error(response.error)
    }
    return response.value
  }

  async providers(
    app: CcSwitchApp,
    scope: 'shared' | 'client' = 'shared',
    dbPath?: string
  ): Promise<CcSwitchProvider[]> {
    const key = JSON.stringify(['providers', resolvedCcSwitchDbPath(dbPath), app, scope])
    return this.cachedRead(key, dbPath, async () =>
      ccSwitchProvidersSchema.parse(
        await this.read((id) => ({ id, kind: 'ccSwitchProviders', app, scope, dbPath }))
      )
    )
  }

  async provider(route: CcSwitchRoute, dbPath?: string): Promise<ResolvedCcSwitchProvider> {
    const key = JSON.stringify(['provider', resolvedCcSwitchDbPath(dbPath), route])
    return this.cachedRead(key, dbPath, async () => {
      const value = ccSwitchResolvedProviderSchema.parse(
        await this.read((id) => ({ id, kind: 'ccSwitchProvider', route, dbPath }))
      )
      if (
        value.authentication !== 'api' ||
        value.app !== route.app ||
        value.providerId !== route.providerId ||
        value.model !== route.model
      ) {
        throw new Error('CC Switch reader returned a different provider.')
      }
      return value
    })
  }

  async selection(
    route: CcSwitchRoute,
    dbPath?: string
  ): Promise<{ name: string; binding: CcSwitchRouteBinding }> {
    const key = JSON.stringify(['selection', resolvedCcSwitchDbPath(dbPath), route])
    return this.cachedRead(key, dbPath, async () => {
      const value = ccSwitchSelectionSchema.parse(
        await this.read((id) => ({ id, kind: 'ccSwitchSelection', route, dbPath }))
      )
      if (
        value.binding.route.app !== route.app ||
        value.binding.route.providerId !== route.providerId ||
        value.binding.route.model !== route.model ||
        value.binding.route.effort !== route.effort
      ) {
        throw new Error('CC Switch reader returned a different route.')
      }
      return value
    })
  }

  async bound(
    binding: CcSwitchRouteBinding,
    dbPath?: string
  ): Promise<ResolvedCcSwitchCliProvider> {
    const key = JSON.stringify(['bound', resolvedCcSwitchDbPath(dbPath), binding])
    return this.cachedRead(key, dbPath, async () => {
      const value = ccSwitchResolvedProviderSchema.parse(
        await this.read((id) => ({ id, kind: 'ccSwitchBoundRoute', binding, dbPath }))
      )
      if (
        value.app !== binding.route.app ||
        value.providerId !== binding.route.providerId ||
        value.model !== binding.route.model ||
        value.endpointIdentity !== binding.endpointIdentity ||
        (value.authentication === 'official') !== (binding.source === 'official')
      ) {
        throw new Error('CC Switch reader returned a different bound route.')
      }
      return value
    })
  }

  async modelCatalogSource(
    source: Pick<CcSwitchModelCatalogRequest, 'app' | 'providerId'>,
    dbPath?: string
  ): Promise<CcSwitchModelCatalogSource> {
    const key = JSON.stringify([
      'modelCatalogSource',
      resolvedCcSwitchDbPath(dbPath),
      source.app,
      source.providerId
    ])
    return this.cachedRead(key, dbPath, async () => {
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
    })
  }
}

let sharedClient: CcSwitchRouteWorkerClient | undefined

export function invalidateCcSwitchRouteCache(): void {
  sharedClient?.invalidateCache()
}

export function listCcSwitchProvidersOffMain(
  app: CcSwitchApp,
  scope: 'shared' | 'client' = 'shared'
): Promise<CcSwitchProvider[]> {
  sharedClient ??= new CcSwitchRouteWorkerClient()
  return sharedClient.providers(app, scope)
}

export function resolveCcSwitchProviderOffMain(
  route: CcSwitchRoute
): Promise<ResolvedCcSwitchProvider> {
  sharedClient ??= new CcSwitchRouteWorkerClient()
  return sharedClient.provider(route)
}

export function resolveCcSwitchCliRouteSelectionOffMain(
  route: CcSwitchRoute
): Promise<{ name: string; binding: CcSwitchRouteBinding }> {
  if (antigravityGatewayAccountId(route.providerId)) {
    return resolveAntigravityGatewaySelection(route)
  }
  sharedClient ??= new CcSwitchRouteWorkerClient()
  return sharedClient.selection(route)
}

export function resolveBoundCcSwitchCliRouteOffMain(
  binding: CcSwitchRouteBinding
): Promise<ResolvedCcSwitchCliProvider> {
  sharedClient ??= new CcSwitchRouteWorkerClient()
  return sharedClient.bound(binding)
}

export function bindCcSwitchCliRouteOffMain(route: CcSwitchRoute): Promise<CcSwitchRouteBinding> {
  if (antigravityGatewayAccountId(route.providerId)) {
    return resolveAntigravityGatewaySelection(route).then((selected) => selected.binding)
  }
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
