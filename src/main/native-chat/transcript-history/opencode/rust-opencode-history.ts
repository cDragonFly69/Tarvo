import type { PipedProcessSpawner } from '@tavro/process-host/process-spec'
import { getRustMultiplexClient } from '../../../rust-runtime/rust-multiplex-client'
import { createRustUsageProcess } from '../../../usage/rollups/rust-usage-process'
import type {
  OpenCodeTranscriptPage,
  OpenCodeTranscriptSignal
} from './transcript-opencode-sqlite-query'

type OpenCodeSignalResponse =
  | { kind: 'opencodeSignal'; signal: OpenCodeTranscriptSignal | null }
  | { kind: 'opencodeError'; message: string }

type OpenCodePageResponse =
  | { kind: 'opencodePage'; page: OpenCodeTranscriptPage | null }
  | { kind: 'opencodeError'; message: string }

type OpenCodeHistoryRequest =
  | { kind: 'signal'; dbPath: string; sessionId: string; agent: 'opencode' | 'zcode' }
  | {
      kind: 'page'
      dbPath: string
      sessionId: string
      limit: number
      beforeMessageRowId: number | null
      agent: 'opencode' | 'zcode'
    }

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object'
}

function decodeSignalResponse(value: unknown): OpenCodeTranscriptSignal | null {
  if (!isRecord(value) || typeof value.kind !== 'string') {
    throw new Error('Invalid Rust OpenCode signal response.')
  }
  if (value.kind === 'opencodeError' && typeof value.message === 'string') {
    throw new Error(value.message)
  }
  if (value.kind === 'opencodeSignal') {
    if (value.signal === null) {
      return null
    }
    if (
      isRecord(value.signal) &&
      typeof value.signal.messageCount === 'number' &&
      typeof value.signal.partCount === 'number' &&
      typeof value.signal.maxMessageRowId === 'number' &&
      typeof value.signal.maxPartTimeUpdated === 'number'
    ) {
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: validated structural fields of OpenCodeTranscriptSignal from Rust JSON output.
      return value.signal as OpenCodeTranscriptSignal
    }
  }
  throw new Error('Invalid Rust OpenCode signal response.')
}

function decodePageResponse(value: unknown): OpenCodeTranscriptPage | null {
  if (!isRecord(value) || typeof value.kind !== 'string') {
    throw new Error('Invalid Rust OpenCode page response.')
  }
  if (value.kind === 'opencodeError' && typeof value.message === 'string') {
    throw new Error(value.message)
  }
  if (value.kind === 'opencodePage') {
    if (value.page === null) {
      return null
    }
    if (
      isRecord(value.page) &&
      Array.isArray(value.page.items) &&
      typeof value.page.hasMore === 'boolean' &&
      (value.page.beforeMessageRowId === null || typeof value.page.beforeMessageRowId === 'number')
    ) {
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: validated structural fields of OpenCodeTranscriptPage from Rust JSON output.
      return value.page as OpenCodeTranscriptPage
    }
  }
  throw new Error('Invalid Rust OpenCode page response.')
}

async function requestOpenCodeHistory(
  request: OpenCodeHistoryRequest,
  signal?: AbortSignal,
  spawnProcess?: PipedProcessSpawner
): Promise<unknown> {
  signal?.throwIfAborted()
  if (!spawnProcess) {
    return getRustMultiplexClient().request<unknown>(
      'opencode-history',
      'call',
      request,
      signal ? { signal } : undefined
    )
  }
  // Injected spawners keep the one-shot process path for tests and before/after benchmarks.
  const runtime = createRustUsageProcess<void>({
    args: () => ['opencode-history'],
    label: 'tavro-rust OpenCode history',
    spawnProcess,
    emptyResult: () => undefined,
    decode(raw) {
      const parsed: unknown = JSON.parse(raw)
      if (!isRecord(parsed) || parsed.kind !== 'opencodeHistoryDone') {
        throw new Error('Rust OpenCode history did not complete.')
      }
    }
  })
  const onAbort = (): void => {
    void runtime.abort().catch(() => {})
  }
  signal?.addEventListener('abort', onAbort, { once: true })
  try {
    const raw = await runtime.requestBatch([`${JSON.stringify(request)}\n`])
    await runtime.finalize()
    return raw
  } finally {
    signal?.removeEventListener('abort', onAbort)
    await runtime.abort().catch(() => {})
  }
}

export async function readOpenCodeTranscriptSignalViaRust(
  args: { dbPath: string; sessionId: string; agent?: 'zcode' },
  signal?: AbortSignal,
  spawnProcess?: PipedProcessSpawner
): Promise<OpenCodeTranscriptSignal | null> {
  const raw = await requestOpenCodeHistory(
    {
      kind: 'signal',
      dbPath: args.dbPath,
      sessionId: args.sessionId,
      agent: args.agent ?? 'opencode'
    },
    signal,
    spawnProcess
  )
  return decodeSignalResponse(raw)
}

export async function readOpenCodeTranscriptPageViaRust(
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
  const raw = await requestOpenCodeHistory(
    {
      kind: 'page',
      dbPath: args.dbPath,
      sessionId: args.sessionId,
      limit: args.limit,
      beforeMessageRowId: args.beforeMessageRowId ?? null,
      agent: args.agent ?? 'opencode'
    },
    signal,
    spawnProcess
  )
  return decodePageResponse(raw)
}

export type { OpenCodeSignalResponse, OpenCodePageResponse }
