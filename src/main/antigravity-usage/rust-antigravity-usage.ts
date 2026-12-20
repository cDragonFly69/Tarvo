import { createRustUsageProcess } from '../usage/rollups/rust-usage-process'
import type { AntigravityDatabaseData } from './antigravity-usage-cache'
import {
  parseAntigravityExternalResponse,
  parseAntigravityJournalResponse,
  type AntigravityExternalRustResult,
  type AntigravityJournalRustResult
} from './rust-antigravity-usage-codec'

const MAX_CACHED_CANDIDATES_PER_FRAME = 512
const MAX_STAMPS_PER_FRAME = 512

export type AntigravityRustOptions = {
  readonly signal?: AbortSignal
  readonly executable?: string
}

export type AntigravityExternalInputItem =
  | {
      readonly kind: 'read'
      readonly index: number
      readonly root: string
      readonly path: string
      readonly sessionId: string
      readonly fallbackTimestamp: number
      readonly returnCacheData: boolean
    }
  | {
      readonly kind: 'cached'
      readonly index: number
      readonly root: string
      readonly path: string
      readonly data: NonNullable<AntigravityDatabaseData>
    }

export async function resolveAntigravityDatabasesWithRust(
  items: readonly AntigravityExternalInputItem[],
  options?: AntigravityRustOptions
): Promise<AntigravityExternalRustResult> {
  if (items.length === 0) {
    return { readResults: [], files: [] }
  }
  options?.signal?.throwIfAborted()
  const proc = createRustUsageProcess<AntigravityExternalRustResult>({
    args: () => ['antigravity-usage'],
    label: 'Rust Antigravity usage',
    emptyResult: () => ({ readResults: [], files: [] }),
    decode: parseAntigravityExternalResponse,
    ...(options?.executable ? { executable: options.executable } : {})
  })
  const onAbort = (): void => {
    void proc.abort()
  }
  options?.signal?.addEventListener('abort', onAbort, { once: true })
  try {
    await proc.write(`${JSON.stringify({ op: 'externalStart', encoding: 'compact-v1' })}\n`)
    for (const item of items) {
      options?.signal?.throwIfAborted()
      if (item.kind === 'read') {
        await proc.write(
          `${JSON.stringify({
            op: 'readDb',
            index: item.index,
            root: item.root,
            path: item.path,
            sessionId: item.sessionId,
            fallbackTimestamp: item.fallbackTimestamp,
            returnCacheData: item.returnCacheData
          })}\n`
        )
      } else {
        await proc.write(
          `${JSON.stringify({
            op: 'cachedDbStart',
            index: item.index,
            root: item.root,
            path: item.path,
            models: [...item.data.models.entries()]
          })}\n`
        )
        for (
          let offset = 0;
          offset < item.data.candidates.length;
          offset += MAX_CACHED_CANDIDATES_PER_FRAME
        ) {
          options?.signal?.throwIfAborted()
          const slice = item.data.candidates.slice(offset, offset + MAX_CACHED_CANDIDATES_PER_FRAME)
          await proc.write(
            `${JSON.stringify({
              op: 'cachedDbCandidates',
              index: item.index,
              candidates: slice
            })}\n`
          )
        }
      }
    }
    const result = await proc.finalize()
    options?.signal?.throwIfAborted()
    return result
  } finally {
    options?.signal?.removeEventListener('abort', onAbort)
    await proc.abort()
  }
}

export async function scanAntigravityJournalWithRust(
  dbPath: string,
  knownStamps: ReadonlyMap<string, string>,
  options?: AntigravityRustOptions
): Promise<AntigravityJournalRustResult> {
  options?.signal?.throwIfAborted()
  const proc = createRustUsageProcess<AntigravityJournalRustResult>({
    args: () => ['antigravity-usage'],
    label: 'Rust Antigravity journal usage',
    emptyResult: () => ({ sessionOrder: [], updatedSessions: [], reusedSessionIds: [] }),
    decode: parseAntigravityJournalResponse,
    ...(options?.executable ? { executable: options.executable } : {})
  })
  const onAbort = (): void => {
    void proc.abort()
  }
  options?.signal?.addEventListener('abort', onAbort, { once: true })
  try {
    await proc.write(`${JSON.stringify({ op: 'journalStart', dbPath })}\n`)
    const entries = [...knownStamps.entries()]
    for (let offset = 0; offset < entries.length; offset += MAX_STAMPS_PER_FRAME) {
      options?.signal?.throwIfAborted()
      const stamps = entries.slice(offset, offset + MAX_STAMPS_PER_FRAME)
      await proc.write(`${JSON.stringify({ op: 'journalKnown', stamps })}\n`)
    }
    const result = await proc.finalize()
    options?.signal?.throwIfAborted()
    return result
  } finally {
    options?.signal?.removeEventListener('abort', onAbort)
    await proc.abort()
  }
}
