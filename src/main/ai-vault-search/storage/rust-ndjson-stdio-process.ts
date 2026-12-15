import { spawnProcess } from '@tavro/process-host'
import type { PipedProcessSpawner } from '@tavro/process-host/process-spec'
import { once } from 'node:events'
import { resolveRustRuntimePath } from '../../rust-runtime/rust-runtime-path'
import {
  killNdjsonChild,
  waitForNdjsonChildExit,
  type PipedChild
} from './rust-ndjson-process-exit'

const MAX_RESPONSE_BYTES = 16 * 1024 * 1024
const MAX_STDERR_BYTES = 8192
const DEFAULT_REQUEST_TIMEOUT_MS = 30_000
const DEFAULT_CLOSE_TIMEOUT_MS = 5_000
const KILL_SETTLE_GRACE_MS = 500

export type RustNdjsonProcessOptions = {
  label: string
  args: readonly string[]
  executable?: string
  spawnProcess?: PipedProcessSpawner
  requestTimeoutMs?: number
  closeTimeoutMs?: number
}

type PendingRequest = {
  id: number
  resolve: (value: Record<string, unknown>) => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout>
  controller: AbortController
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function asError(value: unknown): Error {
  return value instanceof Error ? value : new Error(String(value))
}

/** Persistent `@tavro/process-host` NDJSON request-response transport for `tavro-rust` subcommands. */
export class RustNdjsonStdioProcess {
  private child: PipedChild | null = null
  private stdoutBuf = Buffer.alloc(0)
  private stderrBuf = Buffer.alloc(0)
  private nextId = 1
  private pending: PendingRequest | null = null
  private permanentFailure: Error | null = null
  private closed = false

  constructor(private readonly options: RustNdjsonProcessOptions) {}

  private ensureStarted(): PipedChild {
    if (this.child) {
      return this.child
    }
    if (this.permanentFailure) {
      throw this.permanentFailure
    }
    this.stdoutBuf = Buffer.alloc(0)
    this.stderrBuf = Buffer.alloc(0)
    let proc: PipedChild
    try {
      proc = (this.options.spawnProcess ?? spawnProcess)({
        program: this.options.executable ?? resolveRustRuntimePath(),
        args: [...this.options.args],
        stdio: ['pipe', 'pipe', 'pipe']
      })
    } catch (error) {
      const failure = asError(error)
      this.permanentFailure = failure
      throw failure
    }
    this.child = proc
    const isCurrent = (): boolean => this.child === proc
    // Spawn errors (e.g. missing binary) are unrecoverable; keep failing closed.
    proc.once('error', (error) => {
      if (isCurrent()) {
        this.handleProcessFailure(proc, asError(error), true)
      }
    })
    proc.stdout.on('error', (error) => {
      if (isCurrent()) {
        this.handleProcessFailure(proc, asError(error), false)
      }
    })
    proc.stderr.on('error', (error) => {
      if (isCurrent()) {
        this.handleProcessFailure(proc, asError(error), false)
      }
    })
    proc.stdin.on('error', (error: NodeJS.ErrnoException) => {
      if (error.code !== 'EPIPE' && isCurrent()) {
        this.handleProcessFailure(proc, asError(error), false)
      }
    })
    proc.stdout.on('data', (chunk: Buffer | string) => {
      if (isCurrent()) {
        this.onStdout(proc, Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
      }
    })
    proc.stderr.on('data', (chunk: Buffer | string) => {
      if (!isCurrent() || this.stderrBuf.length >= MAX_STDERR_BYTES) {
        return
      }
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      this.stderrBuf = Buffer.concat([
        this.stderrBuf,
        bytes.subarray(0, MAX_STDERR_BYTES - this.stderrBuf.length)
      ])
    })
    proc.once('close', (code, signal) => {
      if (!isCurrent()) {
        return
      }
      this.child = null
      const stderr = this.stderrBuf.toString('utf8').trim()
      this.stdoutBuf = Buffer.alloc(0)
      this.stderrBuf = Buffer.alloc(0)
      const exitedError = new Error(
        `${this.options.label} exited (${code ?? signal})${stderr ? `: ${stderr}` : ''}`
      )
      if (this.pending) {
        this.failPending(exitedError)
      } else if (!this.closed && (code !== 0 || signal !== null)) {
        // Abnormal exit while idle clears the child so the next request can respawn.
        console.warn(`[tavro-rust] ${exitedError.message}`)
      }
    })
    return proc
  }

  private pendingMatches(id: number): boolean {
    return this.pending?.id === id
  }

  private failPending(error: Error): void {
    const pending = this.pending
    if (!pending) {
      return
    }
    this.pending = null
    clearTimeout(pending.timer)
    pending.controller.abort(error)
    pending.reject(error)
  }

  private handleProcessFailure(proc: PipedChild, error: Error, permanent: boolean): void {
    if (this.child === proc) {
      this.child = null
    }
    if (permanent && !this.permanentFailure) {
      this.permanentFailure = error
    }
    this.stdoutBuf = Buffer.alloc(0)
    this.stderrBuf = Buffer.alloc(0)
    this.failPending(error)
    killNdjsonChild(proc)
  }

  private onStdout(proc: PipedChild, chunk: Buffer): void {
    if (this.child !== proc) {
      return
    }
    if (this.stdoutBuf.length + chunk.length > MAX_RESPONSE_BYTES) {
      this.handleProcessFailure(
        proc,
        new Error(`${this.options.label} response exceeded 16 MiB limit.`),
        false
      )
      return
    }
    this.stdoutBuf = Buffer.concat([this.stdoutBuf, chunk])
    const newline = this.stdoutBuf.indexOf(0x0a)
    if (newline === -1) {
      return
    }
    const line = this.stdoutBuf.subarray(0, newline).toString('utf8')
    this.stdoutBuf = this.stdoutBuf.subarray(newline + 1)
    const pending = this.pending
    if (!pending) {
      this.handleProcessFailure(
        proc,
        new Error(`Unexpected output from ${this.options.label}.`),
        false
      )
      return
    }
    let parsed: unknown
    try {
      parsed = JSON.parse(line)
      if (!isRecord(parsed) || parsed.id !== pending.id) {
        throw new Error(`Mismatched response ID from ${this.options.label}.`)
      }
    } catch (error) {
      this.handleProcessFailure(proc, asError(error), false)
      return
    }
    this.pending = null
    clearTimeout(pending.timer)
    pending.resolve(parsed)
  }

  async send(
    payload: Record<string, unknown>,
    options?: { timeoutMs?: number }
  ): Promise<Record<string, unknown>> {
    if (this.closed) {
      throw new Error(`${this.options.label} client is closed.`)
    }
    if (this.permanentFailure) {
      throw this.permanentFailure
    }
    if (this.pending) {
      throw new Error(`${this.options.label} client is busy.`)
    }
    const id = this.nextId++
    const proc = this.ensureStarted()
    const timeoutMs =
      options?.timeoutMs ?? this.options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS
    const controller = new AbortController()
    const promise = new Promise<Record<string, unknown>>((resolve, reject) => {
      const timer = setTimeout(() => {
        if (!this.pendingMatches(id)) {
          return
        }
        this.handleProcessFailure(
          proc,
          new Error(`${this.options.label} request timed out after ${timeoutMs}ms`),
          false
        )
      }, timeoutMs)
      const unref = (timer as { unref?: () => void }).unref
      if (typeof unref === 'function') {
        unref.call(timer)
      }
      this.pending = { id, resolve, reject, timer, controller }
    })
    try {
      if (!proc.stdin.write(`${JSON.stringify({ id, ...payload })}\n`)) {
        await once(proc.stdin, 'drain', { signal: controller.signal })
      }
    } catch (error) {
      if (this.pendingMatches(id)) {
        this.handleProcessFailure(proc, asError(error), false)
      }
    }
    const raw = await promise
    if (raw.ok === true) {
      return raw
    }
    throw new Error(typeof raw.error === 'string' ? raw.error : `${this.options.label} failed.`)
  }

  async close(options?: { timeoutMs?: number }): Promise<void> {
    if (this.closed) {
      return
    }
    const timeoutMs = options?.timeoutMs ?? this.options.closeTimeoutMs ?? DEFAULT_CLOSE_TIMEOUT_MS
    const procBefore = this.child
    if (!this.permanentFailure && procBefore && procBefore.exitCode === null) {
      try {
        await this.send({ op: 'close' }, { timeoutMs })
      } catch {
        // Requests already failed; unbounded shutdown falls through to forced exit below.
      }
    }
    this.closed = true
    if (this.pending) {
      this.failPending(new Error(`${this.options.label} client is closed.`))
    }
    const proc = this.child ?? procBefore
    this.child = null
    if (!proc) {
      return
    }
    if (proc.exitCode === null) {
      try {
        proc.stdin.end()
      } catch {
        // Ignore already-closed stdin.
      }
      const exited = await waitForNdjsonChildExit(proc, timeoutMs)
      if (!exited && proc.exitCode === null) {
        killNdjsonChild(proc)
        await waitForNdjsonChildExit(proc, Math.min(timeoutMs, KILL_SETTLE_GRACE_MS))
      }
    }
  }

  dispose(): Promise<void> {
    return this.close()
  }
}
