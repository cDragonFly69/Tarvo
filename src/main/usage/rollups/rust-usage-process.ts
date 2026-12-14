import { spawnProcess } from '@tavro/process-host'
import type { PipedProcessSpawner } from '@tavro/process-host/process-spec'
import type { ChildProcessByStdio } from 'node:child_process'
import { once } from 'node:events'
import type { Readable, Writable } from 'node:stream'
import { resolveRustRuntimePath } from '../../rust-runtime/rust-runtime-path'
import { RustUsageOutput } from './rust-usage-output'
import { MAX_EVENT_BYTES } from './rust-usage-frames'

const USAGE_TIMEOUT_MS = 120_000
const MAX_STDERR_BYTES = 8192
const BROKEN_PIPE_EXIT_GRACE_MS = 1_000

export type RustUsageProcessOptions<TResult> = {
  args: () => string[]
  label: string
  emptyResult: () => TResult
  executable?: string
  spawnProcess?: PipedProcessSpawner
} & (
  | { decode: (raw: string) => TResult; decodeBytes?: never }
  | { decode?: never; decodeBytes: (raw: Buffer) => TResult }
)

function isBrokenPipe(error: Error): boolean {
  return (error as NodeJS.ErrnoException).code === 'EPIPE'
}

/** One lifecycle for usage parsing and aggregation, including backpressure and cancellation. */
export function createRustUsageProcess<TResult>(options: RustUsageProcessOptions<TResult>) {
  let child: ChildProcessByStdio<Writable, Readable, Readable> | null = null
  const output = new RustUsageOutput()
  let stderr = Buffer.alloc(0)
  let failure: Error | null = null
  let closed = false
  let exited = false
  const stopped = new AbortController()
  let donePromise: Promise<TResult> | null = null
  let exitResolve: (() => void) | null = null
  let exitPromise: Promise<void> | null = null
  let timeout: ReturnType<typeof setTimeout> | null = null
  let brokenPipe: Error | null = null
  let brokenPipeTimeout: ReturnType<typeof setTimeout> | null = null
  let pendingBatch: { resolve(value: unknown): void; reject(error: Error): void } | null = null

  function killChild(): void {
    if (timeout) {
      clearTimeout(timeout)
      timeout = null
    }
    if (brokenPipeTimeout) {
      clearTimeout(brokenPipeTimeout)
      brokenPipeTimeout = null
    }
    if (child && !exited && !child.killed) {
      child.kill('SIGKILL')
    }
  }

  function recordFailure(error: Error): void {
    if (!failure) {
      failure = error
      stopped.abort(error)
    }
    pendingBatch?.reject(failure)
    pendingBatch = null
    killChild()
  }

  function rememberBrokenPipe(error: Error): void {
    if (!failure && !exited && !brokenPipe) {
      // A failed write can beat the child's final stderr. Give its close event a bounded window.
      brokenPipe = error
      brokenPipeTimeout = setTimeout(() => recordFailure(error), BROKEN_PIPE_EXIT_GRACE_MS)
    }
  }

  async function rejectAfterBrokenPipe(error: Error): Promise<never> {
    // Cancellation or either timeout can still settle the write if close never arrives.
    if (!failure) {
      await once(stopped.signal, 'abort')
    }
    throw failure ?? error
  }

  function receive(chunk: Buffer): void {
    if (failure) {
      return
    }
    try {
      const result = output.receive(chunk, pendingBatch !== null, closed)
      if (result && pendingBatch) {
        const pending = pendingBatch
        pendingBatch = null
        pending.resolve(result.value)
      }
    } catch (error) {
      recordFailure(error instanceof Error ? error : new Error(String(error)))
    }
  }

  function ensureStarted(): ChildProcessByStdio<Writable, Readable, Readable> {
    if (child) {
      return child
    }
    const executable = options.executable ?? resolveRustRuntimePath()
    const proc = (options.spawnProcess ?? spawnProcess)({
      program: executable,
      args: options.args(),
      stdio: ['pipe', 'pipe', 'pipe']
    })
    child = proc
    exitPromise = new Promise((resolve) => {
      exitResolve = resolve
    })
    timeout = setTimeout(() => {
      recordFailure(new Error(`${options.label} timed out.`))
    }, USAGE_TIMEOUT_MS)

    proc.once('error', (error) => recordFailure(error))
    proc.stdout.on('error', recordFailure)
    proc.stderr.on('error', recordFailure)
    proc.stdin.on('error', (error) => {
      if (isBrokenPipe(error)) {
        rememberBrokenPipe(error)
      } else {
        recordFailure(error)
      }
    })
    proc.stdout.on('data', receive)
    proc.stderr.on('data', (chunk: Buffer) => {
      if (stderr.length < MAX_STDERR_BYTES) {
        stderr = Buffer.concat([stderr, chunk.subarray(0, MAX_STDERR_BYTES - stderr.length)])
      }
    })
    proc.once('close', (code, signal) => {
      exited = true
      if (timeout) {
        clearTimeout(timeout)
        timeout = null
      }
      const failed = code !== 0 || signal !== null
      const diagnostic = stderr.toString('utf8').trim()
      if (brokenPipe && (!failed || !diagnostic)) {
        recordFailure(brokenPipe)
      } else if (!closed || failed) {
        recordFailure(
          new Error(
            `${options.label} ${closed ? 'failed' : 'exited before input ended'} (${code ?? signal}): ${diagnostic}`
          )
        )
      }
      exitResolve?.()
    })
    return proc
  }

  async function writeFrame(frame: string | Buffer): Promise<void> {
    if (closed) {
      throw new Error('Cannot add usage events after finalization or abort')
    }
    if (failure) {
      throw failure
    }
    if (brokenPipe) {
      return rejectAfterBrokenPipe(brokenPipe)
    }
    try {
      if (Buffer.byteLength(frame) > MAX_EVENT_BYTES) {
        throw new Error('Rust usage event exceeds 8 MiB.')
      }
      const proc = ensureStarted()
      if (!proc.stdin.write(frame)) {
        await once(proc.stdin, 'drain', { signal: stopped.signal })
      }
      if (failure) {
        throw failure
      }
    } catch (error) {
      const sendError = error instanceof Error ? error : new Error(String(error))
      if (isBrokenPipe(sendError) && child && !exited) {
        rememberBrokenPipe(sendError)
        return rejectAfterBrokenPipe(sendError)
      }
      recordFailure(sendError)
      throw failure
    }
  }

  async function write(frame: string | Buffer): Promise<void> {
    if (pendingBatch) {
      throw new Error('Cannot write usage frames while a batch is pending.')
    }
    await writeFrame(frame)
  }

  async function requestBatch(frames: readonly (string | Buffer)[]): Promise<unknown> {
    if (pendingBatch || closed || failure) {
      throw failure ?? new Error('Rust usage process is unavailable or busy.')
    }
    const response = new Promise<unknown>((resolve, reject) => {
      pendingBatch = { resolve, reject }
    })
    const send = async (): Promise<void> => {
      for (const frame of frames) {
        await writeFrame(frame)
      }
    }
    const [, result] = await Promise.all([send(), response])
    return result
  }

  async function abort(): Promise<void> {
    if (!exited) {
      recordFailure(new Error('Rust usage aggregation aborted.'))
    }
    closed = true
    await exitPromise
    output.clear()
    stderr = Buffer.alloc(0)
  }

  function finalize(): Promise<TResult> {
    if (donePromise) {
      return donePromise
    }
    if (pendingBatch) {
      recordFailure(new Error('Cannot finalize Rust usage while a raw batch is pending.'))
    }
    closed = true
    if (!child) {
      donePromise = failure ? Promise.reject(failure) : Promise.resolve(options.emptyResult())
      return donePromise
    }
    if (!failure && !brokenPipe) {
      child.stdin.end()
    }
    donePromise = exitPromise!.then(() => {
      if (failure) {
        throw failure
      }
      const raw = output.takeBytes()
      stderr = Buffer.alloc(0)
      return options.decodeBytes ? options.decodeBytes(raw) : options.decode(raw.toString('utf8'))
    })
    return donePromise
  }

  return { write, requestBatch, finalize, abort }
}
