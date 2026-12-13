import { spawnProcess } from '@tavro/process-host'
import type { PipedProcessSpawner } from '@tavro/process-host/process-spec'
import type { ChildProcessByStdio } from 'node:child_process'
import { once } from 'node:events'
import type { Readable, Writable } from 'node:stream'
import { resolveRustRuntimePath } from '../../rust-runtime/rust-runtime-path'

const MAX_RESPONSE_BYTES = 16 * 1024 * 1024
const MAX_STDERR_BYTES = 8192

export type RustNdjsonProcessOptions = {
  label: string
  args: readonly string[]
  executable?: string
  spawnProcess?: PipedProcessSpawner
}

type PendingRequest = {
  id: number
  resolve: (value: Record<string, unknown>) => void
  reject: (error: Error) => void
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** Persistent `@tavro/process-host` NDJSON request-response transport for `tavro-rust` subcommands. */
export class RustNdjsonStdioProcess {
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

  constructor(private readonly options: RustNdjsonProcessOptions) {}

  private ensureStarted(): ChildProcessByStdio<Writable, Readable, Readable> {
    if (this.child) {
      return this.child
    }
    const proc = (this.options.spawnProcess ?? spawnProcess)({
      program: this.options.executable ?? resolveRustRuntimePath(),
      args: [...this.options.args],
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
        const stderr = this.stderrBuf.toString('utf8').trim()
        this.fail(
          new Error(
            `${this.options.label} exited (${code ?? signal})${stderr ? `: ${stderr}` : ''}`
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
      this.fail(new Error(`${this.options.label} response exceeded 16 MiB limit.`))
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
      this.fail(new Error(`Unexpected output from ${this.options.label}.`))
      return
    }
    const pending = this.pending
    this.pending = null
    try {
      const parsed: unknown = JSON.parse(line)
      if (!isRecord(parsed) || parsed.id !== pending.id) {
        throw new Error(`Mismatched response ID from ${this.options.label}.`)
      }
      pending.resolve(parsed)
    } catch (error) {
      const err = error instanceof Error ? error : new Error(String(error))
      this.fail(err)
      pending.reject(err)
    }
  }

  async send(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
    if (this.closed) {
      throw new Error(`${this.options.label} client is closed.`)
    }
    if (this.failure) {
      throw this.failure
    }
    if (this.pending) {
      throw new Error(`${this.options.label} client is busy.`)
    }
    const id = this.nextId++
    const proc = this.ensureStarted()
    const promise = new Promise<Record<string, unknown>>((resolve, reject) => {
      this.pending = { id, resolve, reject }
    })
    if (!proc.stdin.write(`${JSON.stringify({ id, ...payload })}\n`)) {
      await once(proc.stdin, 'drain', { signal: this.stopped.signal })
    }
    const raw = await promise
    if (raw.ok === true) {
      return raw
    }
    throw new Error(typeof raw.error === 'string' ? raw.error : `${this.options.label} failed.`)
  }

  async close(): Promise<void> {
    if (this.closed) {
      return
    }
    try {
      if (this.child && !this.exited && !this.failure) {
        await this.send({ op: 'close' })
      }
    } catch {
      // Ignore close errors if process already exited.
    } finally {
      this.closed = true
      this.stopped.abort()
      if (this.child && !this.exited) {
        this.child.stdin.end()
      }
      await this.exitPromise
    }
  }
}
