import type {
  AiVaultSearchRequest,
  AiVaultSearchResponse
} from '../../../shared/ai-vault/search/ai-vault-search-types'
import { RustSessionSearchClient } from '../query/rust-session-search'
import { SessionSearchCursorError } from '../query/session-search-page-cursor'
import {
  formatSessionSearchCursorError,
  formatSessionSearchResponse,
  type SessionSearchHostScope
} from '../session-search-service'

export type SessionSearchReaderResult = {
  result: AiVaultSearchResponse
}

/** Two fixed slots count retiring Rust readers against capacity until their exit. */
export class SessionSearchReaders {
  private readonly slots: { client: RustSessionSearchClient; lane: Promise<void> }[]
  private closed = false

  constructor(
    private readonly path: string,
    private readonly cutoff: number | null
  ) {
    this.slots = Array.from({ length: 2 }, () => ({
      client: new RustSessionSearchClient({
        databasePath: this.path,
        retentionCutoffMs: this.cutoff
      }),
      lane: Promise.resolve()
    }))
  }

  query(
    request: AiVaultSearchRequest,
    scope?: SessionSearchHostScope,
    signal?: AbortSignal
  ): Promise<SessionSearchReaderResult> {
    if (scope?.kind === 'unknown') {
      return Promise.resolve({ result: { kind: 'unavailable', reason: 'scope-unknown' } })
    }
    if (request.cursor === '') {
      return Promise.resolve({ result: { kind: 'malformed-cursor' } })
    }
    const slot =
      this.slots.find((s) => !s.client.retiring && !s.client.busy) ??
      this.slots.find((s) => !s.client.retiring)
    if (this.closed || signal?.aborted || !slot) {
      return Promise.reject(new Error('Could not search sessions'))
    }
    return new Promise((resolve, reject) => {
      let finished = false
      const finish = (error?: unknown, value?: SessionSearchReaderResult) => {
        if (finished) {
          return
        }
        finished = true
        clearTimeout(timer)
        signal?.removeEventListener('abort', abort)
        if (error || !value) {
          reject(error ?? new Error('Could not search sessions'))
        } else {
          resolve(value)
        }
      }
      const abort = () => {
        finish(new Error('Could not search sessions'))
        slot.client.stop()
      }
      const timer = setTimeout(abort, 10_000)
      signal?.addEventListener('abort', abort, { once: true })

      slot.lane = slot.lane
        .then(async () => {
          if (finished || this.closed || slot.client.retiring) {
            return
          }
          const scopedRequest = scope
            ? { ...request, filters: { ...request.filters, scopePaths: scope.paths } }
            : request
          try {
            const raw = await slot.client.search(scopedRequest)
            finish(undefined, { result: formatSessionSearchResponse(raw, request) })
          } catch (error) {
            if (error instanceof SessionSearchCursorError) {
              finish(undefined, { result: formatSessionSearchCursorError(error) })
              return
            }
            throw error
          }
        })
        .catch((error) => finish(error))
    })
  }

  close(): Promise<void> {
    this.closed = true
    for (const slot of this.slots) {
      slot.client.stop()
    }
    return Promise.all(this.slots.map((s) => s.client.retired())).then(() => undefined)
  }
}
