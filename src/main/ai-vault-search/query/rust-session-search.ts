import { spawnProcess } from '@tavro/process-host'
import type { PipedProcessSpawner } from '@tavro/process-host/process-spec'
import type { ChildProcessByStdio } from 'node:child_process'
import { once } from 'node:events'
import type { Readable, Writable } from 'node:stream'
import { resolveRustRuntimePath } from '../../rust-runtime/rust-runtime-path'
import type { SessionSearchRequest, SessionSearchResponse } from './session-search-engine-types'
import {
  SessionSearchCursorError,
  type SessionSearchCursorRejection
} from './session-search-page-cursor'

const MAX_RESPONSE_BYTES = 8 * 1024 * 1024
const MAX_STDERR_BYTES = 8192

export type RustSessionSearchOptions = {
  databasePath: string
  retentionCutoffMs?: number | null
  executable?: string
  spawnProcess?: PipedProcessSpawner
}

type PendingRequest = {
  id: number
  resolve: (value: unknown) => void
  reject: (error: Error) => void
}

type RawCursorError = {
  rejection?: unknown
  actualGeneration?: unknown
  expectedGeneration?: unknown
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object'
}

function isCursorRejection(value: unknown): value is SessionSearchCursorRejection {
  return value === 'stale-generation' || value === 'different-query' || value === 'malformed'
}

function parseCursorError(raw: RawCursorError): SessionSearchCursorError | null {
  if (!isCursorRejection(raw.rejection) || typeof raw.actualGeneration !== 'number') {
    return null
  }
  const expected = typeof raw.expectedGeneration === 'number' ? raw.expectedGeneration : undefined
  return new SessionSearchCursorError(raw.rejection, raw.actualGeneration, expected)
}

/** Persistent `@tavro/process-host` client for `tavro-rust session-search` over bounded JSON lines. */
export class RustSessionSearchClient {
  private child: ChildProcessByStdio<Writable, Readable, Readable> | null = null
  private stdoutBuf = Buffer.alloc(0)
  private stderrBuf = Buffer.alloc(0)
  private nextId = 1
  private pending: PendingRequest | null = null
  private failure: Error | null = null
  private closed = false
  private exited = false
  private exitPromise: Promise<void> | null = null
  private exitResolve: (() => void) | null = null
  private readonly stopped = new AbortController()

  constructor(private readonly options: RustSessionSearchOptions) {}

  get busy(): boolean {
    return this.pending !== null
  }

  get retiring(): boolean {
    return this.closed
  }

  private ensureStarted(): ChildProcessByStdio<Writable, Readable, Readable> {
    if (this.child) {
      return this.child
    }
    const executable = this.options.executable ?? resolveRustRuntimePath()
    const args = ['session-search', '--database', this.options.databasePath]
    if (this.options.retentionCutoffMs !== null && this.options.retentionCutoffMs !== undefined) {
      args.push('--retention-cutoff-ms', String(this.options.retentionCutoffMs))
    }
    const proc = (this.options.spawnProcess ?? spawnProcess)({
      program: executable,
      args,
      stdio: ['pipe', 'pipe', 'pipe']
    })
    this.child = proc
    this.exitPromise = new Promise((resolve) => {
      this.exitResolve = resolve
    })
    proc.once('error', (error) => this.fail(error))
    proc.stdout.on('error', (error) => this.fail(error))
    proc.stderr.on('error', (error) => this.fail(error))
    proc.stdin.on('error', (error: NodeJS.ErrnoException) => {
      if (error.code !== 'EPIPE') {
        this.fail(error)
      }
    })
    proc.stdout.on('data', (chunk: Buffer) => this.onStdout(chunk))
    proc.stderr.on('data', (chunk: Buffer) => {
      if (this.stderrBuf.length < MAX_STDERR_BYTES) {
        this.stderrBuf = Buffer.concat([
          this.stderrBuf,
          chunk.subarray(0, MAX_STDERR_BYTES - this.stderrBuf.length)
        ])
      }
    })
    proc.once('close', (code, signal) => {
      this.exited = true
      if (!this.closed || code !== 0 || signal !== null) {
        const stderrText = this.stderrBuf.toString('utf8').trim()
        this.fail(
          new Error(
            `tavro-rust session-search exited (${code ?? signal})${stderrText ? `: ${stderrText}` : ''}`
          )
        )
      }
      this.exitResolve?.()
    })
    return proc
  }

  private fail(error: Error): void {
    if (!this.failure) {
      this.failure = error
      this.stopped.abort(error)
    }
    if (this.pending) {
      const pending = this.pending
      this.pending = null
      pending.reject(this.failure)
    }
    if (this.child && !this.exited && !this.child.killed) {
      this.child.kill('SIGKILL')
    }
  }

  private onStdout(chunk: Buffer): void {
    if (this.failure) {
      return
    }
    if (this.stdoutBuf.length + chunk.length > MAX_RESPONSE_BYTES) {
      this.fail(new Error('tavro-rust session-search response exceeded 8 MiB limit.'))
      return
    }
    this.stdoutBuf = Buffer.concat([this.stdoutBuf, chunk])
    const newline = this.stdoutBuf.indexOf(0x0a)
    if (newline === -1) {
      return
    }
    const line = this.stdoutBuf.subarray(0, newline).toString('utf8')
    this.stdoutBuf = this.stdoutBuf.subarray(newline + 1)
    if (!this.pending) {
      this.fail(new Error('Unexpected output from tavro-rust session-search.'))
      return
    }
    const pending = this.pending
    this.pending = null
    try {
      const parsed: unknown = JSON.parse(line)
      if (!isRecord(parsed) || parsed.id !== pending.id) {
        throw new Error('Mismatched response ID from tavro-rust session-search.')
      }
      pending.resolve(parsed)
    } catch (error) {
      const err = error instanceof Error ? error : new Error(String(error))
      this.fail(err)
      pending.reject(err)
    }
  }

  private async sendRequest(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
    if (this.closed) {
      throw new Error('Session search reader is closed.')
    }
    if (this.failure) {
      throw this.failure
    }
    if (this.pending) {
      throw new Error('Session search reader is busy.')
    }
    const id = this.nextId++
    const proc = this.ensureStarted()
    const line = `${JSON.stringify({ id, ...payload })}\n`
    const responsePromise = new Promise<unknown>((resolve, reject) => {
      this.pending = { id, resolve, reject }
    })
    if (!proc.stdin.write(line)) {
      await once(proc.stdin, 'drain', { signal: this.stopped.signal })
    }
    const raw = await responsePromise
    if (!isRecord(raw)) {
      throw new Error('Invalid response from tavro-rust session-search.')
    }
    if (raw.ok === true) {
      return raw
    }
    if (isRecord(raw.cursorError)) {
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Verified record shape; parseCursorError validates all fields.
      const cursorErr = parseCursorError(raw.cursorError as RawCursorError)
      if (cursorErr) {
        throw cursorErr
      }
    }
    throw new Error(typeof raw.error === 'string' ? raw.error : 'Session search failed in Rust.')
  }

  async search(request: SessionSearchRequest): Promise<SessionSearchResponse> {
    const raw = await this.sendRequest({ op: 'query', request })
    if (!isRecord(raw.result)) {
      throw new Error('Missing result in tavro-rust session-search response.')
    }
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust serde schema matches SessionSearchResponse.
    return raw.result as SessionSearchResponse
  }

  async generation(): Promise<number> {
    const raw = await this.sendRequest({ op: 'generation' })
    if (typeof raw.generation !== 'number') {
      throw new Error('Missing generation in tavro-rust session-search response.')
    }
    return raw.generation
  }

  stop(): void {
    if (this.closed) {
      return
    }
    this.closed = true
    if (this.pending) {
      const pending = this.pending
      this.pending = null
      pending.reject(new Error('Could not search sessions'))
    }
    if (this.child && !this.exited) {
      this.child.stdin.end()
      if (!this.child.killed) {
        this.child.kill('SIGKILL')
      }
    }
  }

  async retired(): Promise<void> {
    this.closed = true
    if (this.child && !this.exited) {
      this.child.stdin.end()
    }
    await (this.exitPromise ?? Promise.resolve())
    this.stdoutBuf = Buffer.alloc(0)
    this.stderrBuf = Buffer.alloc(0)
  }
}
