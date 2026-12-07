import { spawn, type ChildProcessByStdio } from 'node:child_process'
import type { Readable, Writable } from 'node:stream'
import { resolveRustRuntimePath } from '../../rust-runtime/rust-runtime-path'
import type { UsageEventAggregationResult } from './usage-event-aggregation'
import type { UsageAttributedEventFields } from './usage-rollup-records'

export type RustUsageProvider = 'codex' | 'opencode' | 'muse'
export type RustUsageProjection = 'retained' | 'sessions' | 'daily'

export type RustUsageAggregationOptions = {
  nowMs?: number
  locale?: string
  executable?: string
}

const USAGE_TIMEOUT_MS = 120_000
const MAX_OUTPUT_BYTES = 256 * 1024 * 1024

function resolveHostLocale(): string {
  try {
    const locale = Intl.DateTimeFormat().resolvedOptions().locale
    return locale && locale.trim().length > 0 ? locale.trim() : 'en-US'
  } catch {
    return 'en-US'
  }
}

export type RustUsageAccumulator<
  TEvent extends UsageAttributedEventFields,
  TMetric extends object
> = {
  add(event: TEvent): void
  finalize(): Promise<UsageEventAggregationResult<TMetric>>
  abort(): void
}

/** Streams normalized events to `tavro-rust usage --input -` without buffering the corpus in JS. */
export function createRustUsageAccumulator<
  TEvent extends UsageAttributedEventFields,
  TMetric extends object
>(
  provider: RustUsageProvider,
  projection: RustUsageProjection = 'retained',
  options: RustUsageAggregationOptions = {}
): RustUsageAccumulator<TEvent, TMetric> {
  let child: ChildProcessByStdio<Writable, Readable, Readable> | null = null
  let stdoutChunks: Buffer[] = []
  let stdoutBytes = 0
  let stderrChunks: Buffer[] = []
  let failure: Error | null = null
  let closed = false
  let donePromise: Promise<UsageEventAggregationResult<TMetric>> | null = null
  let exitResolve: ((code: number | null, signal: NodeJS.Signals | null) => void) | null = null
  let exitPromise: Promise<{ code: number | null; signal: NodeJS.Signals | null }> | null = null
  let timeout: ReturnType<typeof setTimeout> | null = null

  function killChild(): void {
    if (timeout) {
      clearTimeout(timeout)
      timeout = null
    }
    if (child && !child.killed) {
      child.kill('SIGKILL')
    }
  }

  function recordFailure(error: Error): void {
    if (!failure) {
      failure = error
    }
    killChild()
  }

  function ensureStarted(): ChildProcessByStdio<Writable, Readable, Readable> {
    if (child) {
      return child
    }
    const executable = options.executable ?? resolveRustRuntimePath()
    const nowMs = options.nowMs ?? Date.now()
    const locale = options.locale ?? resolveHostLocale()
    const proc = spawn(
      executable,
      [
        'usage',
        '--input',
        '-',
        '--provider',
        provider,
        '--projection',
        projection,
        '--now-ms',
        String(nowMs),
        '--locale',
        locale
      ],
      {
        stdio: ['pipe', 'pipe', 'pipe'],
        shell: false,
        windowsHide: true
      }
    ) as ChildProcessByStdio<Writable, Readable, Readable>
    child = proc
    exitPromise = new Promise((resolve) => {
      exitResolve = (code, signal) => resolve({ code, signal })
    })
    timeout = setTimeout(() => {
      recordFailure(new Error(`tavro-rust usage (${provider}/${projection}) timed out.`))
    }, USAGE_TIMEOUT_MS)

    proc.once('error', (error) => recordFailure(error))
    proc.stdin.on('error', (error) => {
      // EPIPE after an early process failure will be surfaced via stderr/exit code.
      if ((error as NodeJS.ErrnoException).code !== 'EPIPE') {
        recordFailure(error)
      }
    })
    proc.stdout.on('data', (chunk: Buffer) => {
      stdoutBytes += chunk.length
      if (stdoutBytes > MAX_OUTPUT_BYTES) {
        recordFailure(new Error(`tavro-rust usage (${provider}) output exceeded 256 MiB.`))
        return
      }
      stdoutChunks.push(chunk)
    })
    proc.stderr.on('data', (chunk: Buffer) => {
      if (stderrChunks.reduce((sum, item) => sum + item.length, 0) < 8192) {
        stderrChunks.push(chunk)
      }
    })
    proc.once('close', (code, signal) => {
      if (timeout) {
        clearTimeout(timeout)
        timeout = null
      }
      exitResolve?.(code, signal)
    })
    return proc
  }

  function add(event: TEvent): void {
    if (closed) {
      throw new Error('Cannot add usage events after finalization or abort')
    }
    if (failure) {
      return
    }
    const proc = ensureStarted()
    proc.stdin.write(`${JSON.stringify(event)}\n`)
  }

  function abort(): void {
    if (closed) {
      return
    }
    closed = true
    killChild()
    stdoutChunks = []
    stderrChunks = []
  }

  function finalize(): Promise<UsageEventAggregationResult<TMetric>> {
    if (donePromise) {
      return donePromise
    }
    closed = true
    if (!child) {
      donePromise = Promise.resolve({ sessions: [], dailyAggregates: [] })
      return donePromise
    }
    const proc = child
    const waitExit = exitPromise!
    proc.stdin.end()
    donePromise = waitExit.then(({ code, signal }) => {
      if (failure) {
        throw failure
      }
      if (code !== 0 || signal !== null) {
        const stderr = Buffer.concat(stderrChunks).toString('utf8').trim()
        throw new Error(
          `tavro-rust usage (${provider}/${projection}) failed (${code ?? signal}): ${stderr}`
        )
      }
      const raw = Buffer.concat(stdoutChunks, stdoutBytes).toString('utf8')
      stdoutChunks = []
      stderrChunks = []
      return JSON.parse(raw) as UsageEventAggregationResult<TMetric>
    })
    return donePromise
  }

  return { add, finalize, abort }
}

export async function aggregateUsageEventsWithRust<
  TEvent extends UsageAttributedEventFields,
  TMetric extends object
>(
  provider: RustUsageProvider,
  events: Iterable<TEvent>,
  projection: RustUsageProjection = 'retained',
  options: RustUsageAggregationOptions = {}
): Promise<UsageEventAggregationResult<TMetric>> {
  const accumulator = createRustUsageAccumulator<TEvent, TMetric>(provider, projection, options)
  try {
    for (const event of events) {
      accumulator.add(event)
    }
    return await accumulator.finalize()
  } catch (error) {
    accumulator.abort()
    throw error
  }
}
