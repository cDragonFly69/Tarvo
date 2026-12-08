import { join } from 'node:path'
import type { SQLInputValue } from 'node:sqlite'
import { WorkerThreadRequestQueue } from '../worker-threads/worker-thread-request-queue'
import {
  currentWorkerEntryLayout,
  resolveWorkerThreadEntryPath
} from '../worker-threads/worker-thread-entry-path'
import { spawnWorkerThread } from '../worker-threads/worker-thread-spawn'
import type { WorkerThreadFactory } from '../worker-threads/worker-thread-transport'
import type {
  ToolDatabasePort,
  ToolDatabaseRequest,
  ToolDatabaseResponse,
  ToolDatabaseStatement
} from './tavro-tool-database-protocol'

const OPERATION_TIMEOUT_MS = 30_000
const MAX_QUEUED_CALLS = 64
const MAX_PENDING_BYTES = 64 * 1024 * 1024

export class ToolDatabase implements ToolDatabasePort {
  private readonly queue: WorkerThreadRequestQueue<ToolDatabaseRequest, ToolDatabaseResponse>
  private pendingBytes = 0
  private readonly pending = new Set<Promise<unknown>>()
  private closing = false

  constructor(
    private readonly profileDirectory: string,
    private readonly filename: string,
    private readonly schema: string,
    factory: WorkerThreadFactory = () =>
      spawnWorkerThread(
        resolveWorkerThreadEntryPath(
          currentWorkerEntryLayout(__dirname),
          'tavro-tool-database-worker-entry.js'
        ),
        { name: 'tavro-tool-database' }
      )
  ) {
    this.queue = new WorkerThreadRequestQueue({
      factory,
      idleTeardownMs: 60_000,
      maxConsecutiveDeaths: 2,
      awaitRetirement: true,
      queueCap: {
        maxQueuedCalls: MAX_QUEUED_CALLS,
        describeFull: () => 'Tool database queue is full.'
      },
      createUnavailableError: (message) => new Error(`Tool database unavailable: ${message}`),
      describeTimeout: (ms) => `Tool database did not confirm completion within ${ms}ms.`,
      describeExit: (code) =>
        `Tool database worker exited (${code}); completion was not confirmed.`,
      describeCrashLoop: (error) => `Tool database worker failed repeatedly: ${error}`,
      onUnavailable: (error) => console.warn('[tavro-tools] Database worker unavailable:', error)
    })
  }

  all(sql: string, parameters: SQLInputValue[] = []) {
    return this.call('all', [{ sql, parameters }])
  }

  async get(sql: string, parameters: SQLInputValue[] = []) {
    return (await this.all(sql, parameters))[0]
  }

  async write(statements: ToolDatabaseStatement[]): Promise<void> {
    await this.call('write', statements)
  }

  private async call(operation: 'all' | 'write', statements: ToolDatabaseStatement[]) {
    if (this.closing) {
      throw new Error('Tool database is closing.')
    }
    const bytes = statements.reduce(
      (total, statement) =>
        total +
        Buffer.byteLength(statement.sql) +
        (statement.parameters ?? []).reduce<number>(
          (size, value) =>
            size +
            (typeof value === 'string'
              ? Buffer.byteLength(value)
              : ArrayBuffer.isView(value)
                ? value.byteLength
                : 8),
          0
        ),
      0
    )
    if (this.pendingBytes + bytes > MAX_PENDING_BYTES) {
      throw new Error('Tool database pending data exceeds its limit.')
    }
    this.pendingBytes += bytes
    const promise = this.queue.dispatch(
      (id) => ({
        id,
        operation,
        statements,
        profileDirectory: this.profileDirectory,
        filename: this.filename,
        schema: this.schema
      }),
      OPERATION_TIMEOUT_MS
    )
    this.pending.add(promise)
    try {
      const response = await promise
      if (!response.ok) {
        throw new Error(response.error)
      }
      return response.rows
    } finally {
      this.pendingBytes -= bytes
      this.pending.delete(promise)
    }
  }

  async close(): Promise<void> {
    this.closing = true
    await Promise.allSettled(this.pending)
    this.queue.dispose()
    await this.queue.retired()
  }
}

export function openToolDatabase(inProfile: string, filename: string, schema: string) {
  const root = join(inProfile, 'tavro-tools')
  return { db: new ToolDatabase(inProfile, filename, schema), path: join(root, filename), root }
}
