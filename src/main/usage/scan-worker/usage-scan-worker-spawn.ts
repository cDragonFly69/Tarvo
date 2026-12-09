import type { Worker } from 'node:worker_threads'
import { resolveRustRuntimePath } from '../../rust-runtime/rust-runtime-path'
import { spawnWorkerThread } from '../../worker-threads/worker-thread-spawn'
import {
  currentWorkerEntryLayout,
  resolveWorkerThreadEntryPath
} from '../../worker-threads/worker-thread-entry-path'
import type { ClaudeUsageDailyAggregate, ClaudeUsageSession } from '../../claude-usage/types'
import type { CodexUsageDailyAggregate, CodexUsageSession } from '../../codex-usage/types'
import type { OpenCodeUsageDailyAggregate, OpenCodeUsageSession } from '../../opencode-usage/types'
import type { MuseUsageDailyAggregate, MuseUsageSession } from '../../muse-usage/types'
import type { UsageScanWorktreeRef } from '../provider-lifecycle/usage-provider-contract'
import type { UsageScanProjection } from './usage-scan-projection'
import type {
  UsageCacheSplitRequest,
  UsageCacheSplitResult,
  UsageSourceCacheRef
} from '../cache/usage-source-cache-file'
import {
  scanClaudeUsageOnWorker,
  scanCodexUsageOnWorker,
  scanMuseUsageOnWorker,
  scanOpenCodeUsageOnWorker,
  UsageScanWorkerClient
} from './usage-scan-worker-client'

// Keep built-entry layout and the shared singleton outside provider stores and the transport client.

export const USAGE_SCAN_WORKER_ENTRY_FILENAME = 'usage-scan-worker-entry.js'

export function scanAntigravityUsageViaWorker(userDataPath: string) {
  return getSharedClient().antigravity(userDataPath)
}

function defaultWorkerFactory(): Worker {
  const workerPath = resolveWorkerThreadEntryPath(
    currentWorkerEntryLayout(__dirname),
    USAGE_SCAN_WORKER_ENTRY_FILENAME
  )
  // Worker startup errors reject through the scheduler; a separate file probe can race startup.
  return spawnWorkerThread(workerPath, {
    name: 'tavro-usage-scan',
    env: {
      ...process.env,
      TAVRO_RUST_RUNTIME_PATH: resolveRustRuntimePath()
    }
  })
}

let sharedClient: UsageScanWorkerClient | null = null

function getSharedClient(): UsageScanWorkerClient {
  sharedClient ??= new UsageScanWorkerClient({ workerFactory: defaultWorkerFactory })
  return sharedClient
}

export function scanClaudeUsageFilesViaWorker(
  worktrees: UsageScanWorktreeRef[],
  sourceCache: UsageSourceCacheRef,
  profileDirs: string[],
  previous?: UsageScanProjection<ClaudeUsageSession, ClaudeUsageDailyAggregate>
): Promise<UsageScanProjection<ClaudeUsageSession, ClaudeUsageDailyAggregate>> {
  return scanClaudeUsageOnWorker(
    (body) =>
      getSharedClient().scan(body.providerId === 'claude' ? { ...body, profileDirs } : body),
    worktrees,
    sourceCache,
    previous
  )
}

export function scanCodexUsageFilesViaWorker(
  worktrees: UsageScanWorktreeRef[],
  sourceCache: UsageSourceCacheRef,
  previous?: UsageScanProjection<CodexUsageSession, CodexUsageDailyAggregate>
): Promise<UsageScanProjection<CodexUsageSession, CodexUsageDailyAggregate>> {
  return scanCodexUsageOnWorker(
    (body) => getSharedClient().scan(body),
    worktrees,
    sourceCache,
    previous
  )
}

export function scanOpenCodeUsageDatabasesViaWorker(
  worktrees: UsageScanWorktreeRef[],
  sourceCache: UsageSourceCacheRef,
  previous?: UsageScanProjection<OpenCodeUsageSession, OpenCodeUsageDailyAggregate>
): Promise<UsageScanProjection<OpenCodeUsageSession, OpenCodeUsageDailyAggregate>> {
  return scanOpenCodeUsageOnWorker(
    (body) => getSharedClient().scan(body),
    worktrees,
    sourceCache,
    previous
  )
}

export function scanMuseUsageFilesViaWorker(
  worktrees: UsageScanWorktreeRef[],
  sourceCache: UsageSourceCacheRef,
  previous?: UsageScanProjection<MuseUsageSession, MuseUsageDailyAggregate>
): Promise<UsageScanProjection<MuseUsageSession, MuseUsageDailyAggregate>> {
  return scanMuseUsageOnWorker(
    (body) => getSharedClient().scan(body),
    worktrees,
    sourceCache,
    previous
  )
}

/** Split source records on the worker; return only report JSON and whether migration occurred. */
export function splitUsageCacheFileViaWorker(
  request: UsageCacheSplitRequest
): Promise<UsageCacheSplitResult> {
  return getSharedClient().splitCacheFile(request)
}

export async function stopUsageScanWorker(): Promise<void> {
  const client = sharedClient
  sharedClient = null
  await client?.dispose()
}
