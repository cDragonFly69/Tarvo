import {
  RUST_MULTIPLEX_SESSION_CLOSE_TIMEOUT_MS,
  getRustMultiplexClient
} from '../rust-runtime/rust-multiplex-client'
import { MAX_EVENT_BYTES } from '../usage/rollups/rust-usage-frames'
import {
  decodeRustClaudeProjection,
  type RustClaudeProjection
} from './rust-claude-projection-output'

export type RustClaudeProjectionInput = {
  keys: string[]
  timestamps: string[]
  cwds: (string | null)[]
  models: (string | null)[]
  partialTailProducedTurn: boolean
  lineCount: number
  committedLineCount: number
  bytesRead: number
  parsedBytes: number
}

export type RustClaudeProjectionContext = {
  previous: RustClaudeProjection | null
  claimed: boolean[]
  timestamps: [string, string | null, boolean][]
  locations: [string | null, string, string, string | null, string | null][]
  thresholds: [string | null, number | null][]
}

function stringList(value: unknown, nullable: false): string[]
function stringList(value: unknown, nullable: true): (string | null)[]
function stringList(value: unknown, nullable: boolean): (string | null)[] {
  if (!Array.isArray(value)) {
    throw new Error('Invalid Rust Claude identity list.')
  }
  return value.map((entry: unknown) => {
    if (typeof entry === 'string' || (nullable && entry === null)) {
      return entry
    }
    throw new Error('Invalid Rust Claude identity.')
  })
}

function offset(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new Error('Invalid Rust Claude byte or line offset.')
  }
  return value
}

function decodeInput(value: unknown): RustClaudeProjectionInput {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    !('kind' in value) ||
    value.kind !== 'claudeProjectionInput' ||
    !('partialTailProducedTurn' in value) ||
    typeof value.partialTailProducedTurn !== 'boolean'
  ) {
    throw new Error('Invalid Rust Claude projection input.')
  }
  const lineCount = offset('lineCount' in value ? value.lineCount : undefined)
  const committedLineCount = offset(
    'committedLineCount' in value ? value.committedLineCount : undefined
  )
  const bytesRead = offset('bytesRead' in value ? value.bytesRead : undefined)
  const parsedBytes = offset('parsedBytes' in value ? value.parsedBytes : undefined)
  if (
    committedLineCount > lineCount ||
    lineCount - committedLineCount > 1 ||
    parsedBytes > bytesRead ||
    (value.partialTailProducedTurn &&
      (lineCount === committedLineCount || parsedBytes === bytesRead))
  ) {
    throw new Error('Invalid Rust Claude snapshot offsets.')
  }
  return {
    keys: stringList('keys' in value ? value.keys : undefined, false),
    timestamps: stringList('timestamps' in value ? value.timestamps : undefined, false),
    cwds: stringList('cwds' in value ? value.cwds : undefined, true),
    models: stringList('models' in value ? value.models : undefined, true),
    partialTailProducedTurn: value.partialTailProducedTurn,
    lineCount,
    committedLineCount,
    bytesRead,
    parsedBytes
  }
}

const MAX_CONTEXT_BYTES = 256 * 1024 * 1024

export function createRustClaudeProjection(fallbackSessionId: string, inputBytes: number) {
  offset(inputBytes)
  const locale = Intl.DateTimeFormat().resolvedOptions().locale
  const client = getRustMultiplexClient()
  const requests = new AbortController()
  let sessionId: string | null = null
  let opening: Promise<string> | null = null
  let failure: Error | null = null
  let closed = false
  let projected = false

  function recordFailure(error: Error): Error {
    if (!failure) {
      failure = error
      requests.abort(error)
    }
    return failure
  }

  function ensureSession(initialData?: string): Promise<string> {
    if (failure) {
      return Promise.reject(failure)
    }
    if (sessionId) {
      return Promise.resolve(sessionId)
    }
    if (!opening) {
      const params: Record<string, unknown> = { fallbackSessionId, inputBytes, locale }
      if (initialData !== undefined) {
        params.data = initialData
      }
      opening = client
        .request<{ session?: unknown }>('claude-projection', 'open', params, {
          signal: requests.signal
        })
        .then((response) => {
          if (typeof response?.session !== 'string') {
            throw new Error('Rust Claude projection open returned no session.')
          }
          sessionId = response.session
          return response.session
        })
        .catch((error: unknown) => {
          throw recordFailure(error instanceof Error ? error : new Error(String(error)))
        })
    }
    return opening
  }

  return {
    async write(frame: string | Buffer): Promise<void> {
      if (closed) {
        throw new Error('Cannot add usage events after finalization or abort')
      }
      if (failure) {
        throw failure
      }
      const bytes = Buffer.isBuffer(frame) ? frame : Buffer.from(frame, 'utf8')
      if (bytes.length > MAX_EVENT_BYTES) {
        throw recordFailure(new Error('Rust usage event exceeds 8 MiB.'))
      }
      try {
        const opensWithData = !sessionId && !opening
        const sid = await ensureSession(opensWithData ? bytes.toString('base64') : undefined)
        if (opensWithData) {
          return
        }
        await client.request(
          'claude-projection',
          'write',
          { session: sid, data: bytes.toString('base64') },
          { signal: requests.signal }
        )
      } catch (error) {
        throw recordFailure(error instanceof Error ? error : new Error(String(error)))
      }
    },
    async prepare(): Promise<RustClaudeProjectionInput> {
      if (failure) {
        throw failure
      }
      if (closed) {
        throw new Error('Rust Claude projection is unavailable or busy.')
      }
      try {
        const sid = await ensureSession()
        const response = await client.request<unknown>(
          'claude-projection',
          'prepare',
          { session: sid },
          { signal: requests.signal }
        )
        return decodeInput(response)
      } catch (error) {
        throw recordFailure(error instanceof Error ? error : new Error(String(error)))
      }
    },
    async project(context: RustClaudeProjectionContext): Promise<RustClaudeProjection> {
      if (failure) {
        throw failure
      }
      if (closed) {
        throw new Error('Rust Claude projection is unavailable or busy.')
      }
      const bytes = Buffer.from(JSON.stringify(context))
      if (bytes.length > MAX_CONTEXT_BYTES) {
        throw new Error('Claude projection context exceeds 256 MiB.')
      }
      try {
        const sid = await ensureSession()
        const response = await client.request<RustClaudeProjection>(
          'claude-projection',
          'project',
          { session: sid, context },
          { signal: requests.signal }
        )
        sessionId = null
        projected = true
        return decodeRustClaudeProjection(JSON.stringify(response))
      } catch (error) {
        throw recordFailure(error instanceof Error ? error : new Error(String(error)))
      }
    },
    async abort(): Promise<void> {
      if (!projected) {
        recordFailure(new Error('Rust usage aggregation aborted.'))
      }
      closed = true
      const sid = sessionId
      sessionId = null
      if (sid && !projected) {
        try {
          await client.request(
            'claude-projection',
            'close',
            { session: sid },
            { timeoutMs: RUST_MULTIPLEX_SESSION_CLOSE_TIMEOUT_MS }
          )
        } catch {
          /* session already dropped or binary unavailable */
        }
      }
    }
  }
}
