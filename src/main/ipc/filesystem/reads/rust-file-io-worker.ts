import { spawnProcess } from '@tavro/process-host'
import type { ChildProcessByStdio } from 'node:child_process'
import type { Readable, Writable } from 'node:stream'
import { resolveRustRuntimePath } from '../../../rust-runtime/rust-runtime-path'

// 50 MiB file reads/writes encoded as UTF-8 or base64 JSON lines fit comfortably within 80 MiB.
const MAX_LINE_BYTES = 80 * 1024 * 1024
const MAX_STDERR_BYTES = 64 * 1024

type PendingEntry<TResponse> = {
  resolve: (value: TResponse) => void
  reject: (error: Error) => void
}

export class RustFileIoWorker<
  TRequest extends object,
  TResponse extends { ok?: boolean; error?: string; code?: string }
> {
  private readonly executableOverride?: string
  private child: ChildProcessByStdio<Writable, Readable, Readable> | null = null
  private pending: PendingEntry<TResponse>[] = []
  private stdoutBuffer = ''
  private stderrBuffer = ''
  private disposed = false

  constructor(executableOverride?: string) {
    this.executableOverride = executableOverride
  }

  request(payload: TRequest): Promise<TResponse> {
    if (this.disposed) {
      return Promise.reject(new Error('Rust worker (workspace-file-io) is disposed'))
    }
    let child: ChildProcessByStdio<Writable, Readable, Readable>
    try {
      child = this.ensureChild()
    } catch (error) {
      return Promise.reject(error instanceof Error ? error : new Error(String(error)))
    }
    const line = `${JSON.stringify(payload)}\n`
    return new Promise<TResponse>((resolve, reject) => {
      const entry: PendingEntry<TResponse> = { resolve, reject }
      this.pending.push(entry)
      try {
        child.stdin.write(line, 'utf8')
      } catch (error) {
        const idx = this.pending.indexOf(entry)
        if (idx !== -1) {
          this.pending.splice(idx, 1)
        }
        reject(error instanceof Error ? error : new Error(String(error)))
      }
    })
  }

  dispose(): void {
    this.disposed = true
    this.teardownChild(new Error('Rust worker (workspace-file-io) disposed'))
  }

  private ensureChild(): ChildProcessByStdio<Writable, Readable, Readable> {
    if (this.child && !this.child.killed && this.child.exitCode === null) {
      return this.child
    }
    const program = this.executableOverride ?? resolveRustRuntimePath()
    const child = spawnProcess({
      program,
      args: ['workspace-file-io'],
      stdio: ['pipe', 'pipe', 'pipe']
    })
    this.child = child
    this.stdoutBuffer = ''
    this.stderrBuffer = ''

    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => {
      if (this.child !== child) {
        return
      }
      this.stdoutBuffer += chunk
      if (Buffer.byteLength(this.stdoutBuffer, 'utf8') > MAX_LINE_BYTES) {
        this.teardownChild(
          new Error('Rust worker (workspace-file-io) stdout exceeded 80 MiB limit')
        )
        return
      }
      let newlineIdx = this.stdoutBuffer.indexOf('\n')
      while (newlineIdx !== -1) {
        const rawLine = this.stdoutBuffer.slice(0, newlineIdx).trim()
        this.stdoutBuffer = this.stdoutBuffer.slice(newlineIdx + 1)
        if (rawLine.length > 0) {
          this.handleResponseLine(rawLine)
        }
        newlineIdx = this.stdoutBuffer.indexOf('\n')
      }
    })

    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (chunk: string) => {
      if (this.child !== child) {
        return
      }
      if (this.stderrBuffer.length < MAX_STDERR_BYTES) {
        this.stderrBuffer += chunk.slice(0, MAX_STDERR_BYTES - this.stderrBuffer.length)
      }
    })

    child.stdin.on('error', (error: NodeJS.ErrnoException) => {
      if (this.child !== child || error.code === 'EPIPE') {
        return
      }
      this.teardownChild(error)
    })

    child.on('error', (error) => {
      if (this.child !== child) {
        return
      }
      this.teardownChild(error)
    })

    child.on('close', (code, signal) => {
      if (this.child !== child) {
        return
      }
      const stderrText = this.stderrBuffer.trim()
      const detail = stderrText ? `: ${stderrText}` : ''
      this.teardownChild(
        new Error(
          `Rust worker (workspace-file-io) exited (code=${code ?? 'null'}, signal=${signal ?? 'null'})${detail}`
        )
      )
    })

    return child
  }

  private handleResponseLine(rawLine: string): void {
    const entry = this.pending.shift()
    if (!entry) {
      return
    }
    try {
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust NDJSON worker response matches TResponse envelope and ok flag is checked below.
      const parsed = JSON.parse(rawLine) as TResponse
      if (parsed.ok === false) {
        const err = new Error(parsed.error || 'Rust worker (workspace-file-io) returned error')
        if (parsed.code) {
          Object.assign(err, { code: parsed.code })
        }
        entry.reject(err)
        return
      }
      entry.resolve(parsed)
    } catch (error) {
      entry.reject(
        error instanceof Error ? error : new Error('Invalid JSON from workspace-file-io')
      )
    }
  }

  private teardownChild(reason: Error): void {
    const active = this.child
    this.child = null
    this.stdoutBuffer = ''
    this.stderrBuffer = ''
    const waiters = this.pending
    this.pending = []
    if (active) {
      try {
        active.stdin.end()
      } catch {
        /* ignore */
      }
      try {
        if (active.exitCode === null && !active.killed) {
          active.kill()
        }
      } catch {
        /* ignore */
      }
    }
    for (const waiter of waiters) {
      waiter.reject(reason)
    }
  }
}
