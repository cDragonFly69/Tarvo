import type { PipedProcessSpawner } from '@tavro/process-host/process-spec'
import type { NativeChatMessage } from '../../../../shared/native-chat/native-chat-types'
import { createRustUsageProcess } from '../../../usage/rollups/rust-usage-process'
import type {
  OpenCodeTranscriptPage,
  OpenCodeTranscriptSignal
} from '../opencode/transcript-opencode-sqlite-query'

export type RustSqliteHistoryRequest =
  | { kind: 'hermes-history'; dbPath: string; sessionId: string }
  | { kind: 'hermes-exists'; dbPath: string; sessionId: string }
  | { kind: 'opencode-signal'; dbPath: string; sessionId: string; agent?: 'zcode' }
  | {
      kind: 'opencode-page'
      dbPath: string
      sessionId: string
      limit: number
      beforeMessageRowId?: number
      agent?: 'zcode'
    }

type SqliteHistoryResponse =
  | { kind: 'sqliteResult'; value: unknown }
  | { kind: 'sqliteError'; message: string }

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object'
}

function decodeResponse(value: unknown): SqliteHistoryResponse {
  if (!isRecord(value) || typeof value.kind !== 'string') {
    throw new Error('Invalid Rust SQLite history response.')
  }
  if (value.kind === 'sqliteError' && typeof value.message === 'string') {
    return { kind: 'sqliteError', message: value.message }
  }
  if (value.kind === 'sqliteResult' && 'value' in value) {
    return { kind: 'sqliteResult', value: value.value }
  }
  throw new Error('Invalid Rust SQLite history response.')
}

export async function queryRustSqliteHistory(
  request: RustSqliteHistoryRequest,
  signal?: AbortSignal,
  spawnProcess?: PipedProcessSpawner
): Promise<unknown> {
  signal?.throwIfAborted()
  const runtime = createRustUsageProcess<true>({
    args: () => ['sqlite-history'],
    label: 'tavro-rust SQLite history',
    spawnProcess,
    emptyResult: () => true,
    decode(raw) {
      const done: unknown = JSON.parse(raw)
      if (!isRecord(done) || done.kind !== 'sqliteDone') {
        throw new Error('Rust SQLite history did not finish cleanly.')
      }
      return true
    }
  })
  let stopping: Promise<void> | null = null
  const close = (): Promise<void> => {
    signal?.removeEventListener('abort', onAbort)
    stopping ??= runtime.abort()
    return stopping
  }
  const onAbort = (): void => {
    void close().catch((error: unknown) =>
      console.warn('[sqlite-history] Rust cleanup failed:', error)
    )
  }
  signal?.addEventListener('abort', onAbort, { once: true })
  let finalized = false
  try {
    const response = decodeResponse(await runtime.requestBatch([`${JSON.stringify(request)}\n`]))
    if (response.kind === 'sqliteError') {
      throw new Error(response.message)
    }
    signal?.removeEventListener('abort', onAbort)
    finalized = true
    await runtime.finalize()
    return response.value
  } finally {
    if (!finalized) {
      await close()
    }
  }
}

export async function readHermesHistoryViaRust(
  args: { dbPath: string; sessionId: string },
  signal?: AbortSignal,
  spawnProcess?: PipedProcessSpawner
): Promise<NativeChatMessage[] | null> {
  const value = await queryRustSqliteHistory(
    { kind: 'hermes-history', dbPath: args.dbPath, sessionId: args.sessionId },
    signal,
    spawnProcess
  )
  if (value !== null && !Array.isArray(value)) {
    throw new Error('Invalid Hermes transcript')
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust sqlite-history returns NativeChatMessage[] or null.
  return value as NativeChatMessage[] | null
}

export async function hasHermesSessionViaRust(
  args: { dbPath: string; sessionId: string },
  signal?: AbortSignal,
  spawnProcess?: PipedProcessSpawner
): Promise<{ exists: boolean }> {
  const value = await queryRustSqliteHistory(
    { kind: 'hermes-exists', dbPath: args.dbPath, sessionId: args.sessionId },
    signal,
    spawnProcess
  )
  if (!isRecord(value) || typeof value.exists !== 'boolean') {
    throw new Error('Invalid Hermes session check')
  }
  return { exists: value.exists }
}

export async function readOpenCodeSignalViaRust(
  args: { dbPath: string; sessionId: string; agent?: 'zcode' },
  signal?: AbortSignal,
  spawnProcess?: PipedProcessSpawner
): Promise<OpenCodeTranscriptSignal | null> {
  const value = await queryRustSqliteHistory(
    {
      kind: 'opencode-signal',
      dbPath: args.dbPath,
      sessionId: args.sessionId,
      ...(args.agent ? { agent: args.agent } : {})
    },
    signal,
    spawnProcess
  )
  if (value !== null && (!isRecord(value) || typeof value.messageCount !== 'number')) {
    throw new Error('Invalid OpenCode transcript signal')
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust sqlite-history returns OpenCodeTranscriptSignal or null.
  return value as OpenCodeTranscriptSignal | null
}

export async function readOpenCodePageViaRust(
  args: {
    dbPath: string
    sessionId: string
    limit: number
    beforeMessageRowId?: number
    agent?: 'zcode'
  },
  signal?: AbortSignal,
  spawnProcess?: PipedProcessSpawner
): Promise<OpenCodeTranscriptPage | null> {
  const value = await queryRustSqliteHistory(
    {
      kind: 'opencode-page',
      dbPath: args.dbPath,
      sessionId: args.sessionId,
      limit: args.limit,
      ...(args.beforeMessageRowId !== undefined
        ? { beforeMessageRowId: args.beforeMessageRowId }
        : {}),
      ...(args.agent ? { agent: args.agent } : {})
    },
    signal,
    spawnProcess
  )
  if (value !== null && (!isRecord(value) || !Array.isArray(value.items))) {
    throw new Error('Invalid OpenCode transcript page')
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust sqlite-history returns OpenCodeTranscriptPage or null.
  return value as OpenCodeTranscriptPage | null
}

export function readLocalSqliteNativeChatViaRust(
  request: {
    kind: 'hermes-history' | 'hermes-exists' | 'native-signal' | 'native-page'
    dbPath: string
    sessionId: string
    limit?: number
    beforeMessageRowId?: number
    agent?: 'zcode'
  },
  signal?: AbortSignal
) {
  if (request.kind === 'hermes-history') {
    return readHermesHistoryViaRust(
      { dbPath: request.dbPath, sessionId: request.sessionId },
      signal
    )
  }
  if (request.kind === 'hermes-exists') {
    return hasHermesSessionViaRust({ dbPath: request.dbPath, sessionId: request.sessionId }, signal)
  }
  if (request.kind === 'native-signal') {
    return readOpenCodeSignalViaRust(
      { dbPath: request.dbPath, sessionId: request.sessionId, agent: request.agent },
      signal
    )
  }
  return readOpenCodePageViaRust(
    {
      dbPath: request.dbPath,
      sessionId: request.sessionId,
      limit: request.limit ?? 50,
      beforeMessageRowId: request.beforeMessageRowId,
      agent: request.agent
    },
    signal
  )
}
