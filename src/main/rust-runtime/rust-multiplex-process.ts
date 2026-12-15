import { spawnProcess } from '@tavro/process-host'
import type { ChildProcessByStdio } from 'node:child_process'
import type { Readable, Writable } from 'node:stream'
import { createNdjsonParser } from '../../shared/json-stream/main-process-ndjson-framer'
import { resolveRustRuntimePath } from './rust-runtime-path'

export const RUST_MULTIPLEX_MAX_LINE_BYTES = 128 * 1024 * 1024
export const RUST_MULTIPLEX_DISPOSE_KILL_TIMEOUT_MS = 1_000
const MAX_STDERR_BYTES = 64 * 1024

export type RustMultiplexProcessOptions = {
  executable?: string
  spawn?: typeof spawnProcess
  maxLineBytes?: number
  onMessage: (message: unknown) => void
  onFailure: (error: Error) => void
}

function callHandleRef(handle: object | null | undefined, method: 'ref' | 'unref'): void {
  if (!handle) {
    return
  }
  const fn: unknown = Reflect.get(handle, method)
  if (typeof fn !== 'function') {
    return
  }
  try {
    Reflect.apply(fn, handle, [])
  } catch {
    /* already closed */
  }
}

/** Owns the single `serve-multiplex` child, bounded NDJSON framing, and idle ref state. */
export class RustMultiplexProcess {
  private readonly executableOverride?: string
  private readonly spawnImpl: typeof spawnProcess
  private readonly maxLineBytes: number
  private readonly onMessageCallback: (message: unknown) => void
  private readonly onFailureCallback: (error: Error) => void
  private readonly framer: ReturnType<typeof createNdjsonParser>
  private child: ChildProcessByStdio<Writable, Readable, Readable> | null = null
  private stderrBuffer = ''
  private active = false

  constructor(options: RustMultiplexProcessOptions) {
    this.executableOverride = options.executable
    this.spawnImpl = options.spawn ?? spawnProcess
    this.maxLineBytes = options.maxLineBytes ?? RUST_MULTIPLEX_MAX_LINE_BYTES
    this.onMessageCallback = options.onMessage
    this.onFailureCallback = options.onFailure
    this.framer = createNdjsonParser(
      (message) => this.onMessageCallback(message),
      (error) => this.abortWith(error, true),
      { maxLineBytes: this.maxLineBytes }
    )
  }

  get pid(): number | null {
    return this.child?.pid ?? null
  }

  /** Idle channels are unref'd so background/test hosts can exit; in-flight requests are ref'd. */
  setActive(active: boolean): void {
    this.active = active
    if (this.child) {
      this.applyRefs(this.child, active)
    }
  }

  writeLine(line: string): void {
    const child = this.ensureChild()
    child.stdin.write(line, 'utf8')
  }

  fail(error: Error, killImmediately: boolean): void {
    this.abortWith(error, killImmediately)
  }

  async closeGracefully(timeoutMs = RUST_MULTIPLEX_DISPOSE_KILL_TIMEOUT_MS): Promise<void> {
    const activeChild = this.child
    this.child = null
    this.stderrBuffer = ''
    this.framer.reset()
    if (!activeChild || activeChild.exitCode !== null || activeChild.signalCode !== null) {
      return
    }
    this.applyRefs(activeChild, true)
    await new Promise<void>((resolve) => {
      let settled = false
      const finish = (): void => {
        if (settled) {
          return
        }
        settled = true
        clearTimeout(killTimer)
        activeChild.off('close', finish)
        activeChild.off('exit', finish)
        resolve()
      }
      const killTimer = setTimeout(() => {
        try {
          if (activeChild.exitCode === null && !activeChild.killed) {
            activeChild.kill('SIGKILL')
          }
        } catch {
          /* already gone */
        }
        finish()
      }, timeoutMs)
      killTimer.unref?.()
      activeChild.once('close', finish)
      activeChild.once('exit', finish)
      try {
        activeChild.stdin.end()
      } catch {
        finish()
      }
    })
  }

  private abortWith(reason: Error, killImmediately: boolean): void {
    const activeChild = this.child
    this.child = null
    this.stderrBuffer = ''
    this.framer.reset()
    if (activeChild) {
      try {
        activeChild.stdin.end()
      } catch {
        /* ignore */
      }
      if (killImmediately) {
        try {
          if (activeChild.exitCode === null && !activeChild.killed) {
            activeChild.kill()
          }
        } catch {
          /* already gone */
        }
      }
    }
    this.onFailureCallback(reason)
  }

  private ensureChild(): ChildProcessByStdio<Writable, Readable, Readable> {
    if (this.child && !this.child.killed && this.child.exitCode === null) {
      return this.child
    }
    const program = this.executableOverride ?? resolveRustRuntimePath()
    const child = this.spawnImpl({
      program,
      args: ['serve-multiplex', '--max-line-bytes', String(this.maxLineBytes)],
      stdio: ['pipe', 'pipe', 'pipe']
    })
    this.child = child
    this.stderrBuffer = ''
    this.framer.reset()
    this.applyRefs(child, this.active)

    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => {
      if (this.child !== child) {
        return
      }
      this.framer.feed(chunk)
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
      this.abortWith(error, true)
    })
    child.stdout.on('error', (error: Error) => {
      if (this.child === child) {
        this.abortWith(error, true)
      }
    })
    child.stderr.on('error', (error: Error) => {
      if (this.child === child) {
        this.abortWith(error, true)
      }
    })
    child.on('error', (error: Error) => {
      if (this.child === child) {
        this.abortWith(error, true)
      }
    })
    child.on('close', (code: number | null, signal: NodeJS.Signals | null) => {
      if (this.child !== child) {
        return
      }
      const stderrText = this.stderrBuffer.trim()
      const detail = stderrText ? `: ${stderrText}` : ''
      this.abortWith(
        new Error(
          `Rust multiplex process exited (code=${code ?? 'null'}, signal=${signal ?? 'null'})${detail}`
        ),
        false
      )
    })
    return child
  }

  private applyRefs(
    child: ChildProcessByStdio<Writable, Readable, Readable>,
    active: boolean
  ): void {
    const method = active ? 'ref' : 'unref'
    callHandleRef(child, method)
    callHandleRef(child.stdin, method)
    callHandleRef(child.stdout, method)
    callHandleRef(child.stderr, method)
  }
}
