import { spawnProcess } from '@tavro/process-host'
import type { PipedProcessSpawner } from '@tavro/process-host/process-spec'
import type { ChildProcessByStdio } from 'node:child_process'
import type { Readable, Writable } from 'node:stream'
import { resolveRustRuntimePath } from '../rust-runtime/rust-runtime-path'

const MAX_RESPONSE_BYTES = 16 * 1024 * 1024
const MAX_STDERR_BYTES = 8192

export type RustQuotaCatalogClientOptions = {
  executable?: string
  spawnProcess?: PipedProcessSpawner
}

type PendingRequest = {
  id: number
  resolve: (value: unknown) => void
  reject: (error: Error) => void
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** Persistent `@tavro/process-host` NDJSON transport for `tavro-rust quota-and-catalog`. */
export class RustQuotaCatalogClient {
  private child: ChildProcessByStdio<Writable, Readable, Readable> | null = null
  private stdoutBuf = Buffer.alloc(0)
  private stderrBuf = Buffer.alloc(0)
  private nextId = 1
  private pending: PendingRequest | null = null
  private queue: Promise<void> = Promise.resolve()
  private failure: Error | null = null
  private closed = false
  private exited = false

  constructor(private readonly options: RustQuotaCatalogClientOptions = {}) {}

  private ensureStarted(): ChildProcessByStdio<Writable, Readable, Readable> {
    if (this.failure) {
      throw this.failure
    }
    if (this.child) {
      return this.child
    }
    const executable = this.options.executable ?? resolveRustRuntimePath()
    const proc = (this.options.spawnProcess ?? spawnProcess)({
      program: executable,
      args: ['quota-and-catalog'],
      stdio: ['pipe', 'pipe', 'pipe']
    })
    this.child = proc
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
            `tavro-rust quota-and-catalog exited (${code ?? signal})${stderr ? `: ${stderr}` : ''}`
          )
        )
      }
    })
    return proc
  }

  private fail(error: Error): void {
    if (!this.failure) {
      this.failure = error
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
      this.fail(new Error('tavro-rust quota-and-catalog response exceeded 16 MiB limit.'))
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
      this.fail(new Error('Unexpected output from tavro-rust quota-and-catalog.'))
      return
    }
    this.pending = null
    try {
      const parsed: unknown = JSON.parse(line)
      if (!isRecord(parsed) || parsed.id !== pending.id) {
        pending.reject(
          new Error('Invalid or mismatched response from tavro-rust quota-and-catalog.')
        )
        return
      }
      if (parsed.ok !== true) {
        const msg =
          typeof parsed.error === 'string'
            ? parsed.error
            : 'tavro-rust quota-and-catalog returned an error.'
        pending.reject(new Error(msg))
        return
      }
      pending.resolve(parsed.result)
    } catch (error) {
      pending.reject(error instanceof Error ? error : new Error(String(error)))
    }
  }

  request<T>(op: string, payload: Record<string, unknown>): Promise<T> {
    const run = async (): Promise<T> => {
      const proc = this.ensureStarted()
      if (this.failure) {
        throw this.failure
      }
      const id = this.nextId++
      const line = `${JSON.stringify({ id, op, ...payload })}\n`
      return await new Promise<T>((resolve, reject) => {
        this.pending = {
          id,
          resolve: (value) => resolve(value as T),
          reject
        }
        proc.stdin.write(line, (error) => {
          if (error) {
            this.fail(error)
          }
        })
      })
    }
    const result = this.queue.then(run, run)
    this.queue = result.then(
      () => undefined,
      () => undefined
    )
    return result
  }

  close(): void {
    if (this.closed) {
      return
    }
    this.closed = true
    if (this.child && !this.exited) {
      this.child.stdin.end()
    }
  }
}

let sharedClient: RustQuotaCatalogClient | null = null
let sharedClientKey: string | null = null

export async function callRustQuotaCatalog<T>(
  op: string,
  payload: Record<string, unknown>,
  options?: RustQuotaCatalogClientOptions
): Promise<T> {
  const ephemeral = Boolean(options?.executable || options?.spawnProcess)
  let client: RustQuotaCatalogClient
  if (ephemeral) {
    client = new RustQuotaCatalogClient(options)
  } else {
    const resolved = resolveRustRuntimePath()
    if (sharedClient && sharedClientKey === resolved) {
      client = sharedClient
    } else {
      sharedClient?.close()
      sharedClient = new RustQuotaCatalogClient({ executable: resolved })
      sharedClientKey = resolved
      client = sharedClient
    }
  }
  try {
    return await client.request<T>(op, payload)
  } finally {
    if (ephemeral) {
      client.close()
    }
  }
}
