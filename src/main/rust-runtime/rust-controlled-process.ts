import { spawnProcess } from '@tavro/process-host'
import { resolveRustRuntimePath } from './rust-runtime-path'

const MAX_RESPONSE_BYTES = 24 * 1024 * 1024
const DEFAULT_TIMEOUT_MS = 120_000
const DEFAULT_CANCEL_GRACE_MS = 2_000
const HOST_SAFETY_ALLOWANCE_MS = 5_000

export type ControlledProcessRequest = {
  program: string
  args?: string[]
  cwd?: string
  env?: Record<string, string>
  stdinText?: string
  timeoutMs?: number
  cancelGraceMs?: number
  maxOutputBytes?: number
  outputCapture?: 'head' | 'tail'
  killOnOutputLimit?: boolean
}

export type ControlledProcessState =
  | 'completed'
  | 'timed_out'
  | 'cancelled'
  | 'output_limit_killed'
  | 'spawn_failed'

export type ControlledProcessResult = {
  state: ControlledProcessState
  code: number | null
  signal: number | null
  stdout: string
  stderr: string
  timedOut: boolean
  cancelled: boolean
  outputTruncated: boolean
  groupQuiet: boolean
  error?: string
}

export function runControlledProcessViaRust(
  request: ControlledProcessRequest,
  options: { signal?: AbortSignal; executable?: string } = {}
): Promise<ControlledProcessResult> {
  const executable = options.executable ?? resolveRustRuntimePath()
  const timeoutMs = request.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const cancelGraceMs = request.cancelGraceMs ?? DEFAULT_CANCEL_GRACE_MS

  return new Promise((resolve, reject) => {
    let child
    try {
      child = spawnProcess({
        program: executable,
        args: ['runtime-run'],
        stdio: ['pipe', 'pipe', 'pipe']
      })
    } catch (error) {
      reject(error instanceof Error ? error : new Error(String(error)))
      return
    }

    const stdoutChunks: Buffer[] = []
    let stdoutBytes = 0
    const stderrChunks: Buffer[] = []
    let settled = false

    const finish = (outcome: { ok: ControlledProcessResult } | { err: Error }): void => {
      if (settled) {
        return
      }
      settled = true
      clearTimeout(timer)
      options.signal?.removeEventListener('abort', onAbort)
      if ('err' in outcome) {
        try {
          child.kill('SIGKILL')
        } catch {
          /* ignore */
        }
        reject(outcome.err)
      } else {
        try {
          child.stdin.end()
        } catch {
          /* ignore */
        }
        resolve(outcome.ok)
      }
    }

    const onAbort = (): void => {
      // Closing stdin signals tavro-rust runtime-run to terminate & reap the child process group.
      try {
        child.stdin.end()
      } catch {
        /* ignore */
      }
    }

    if (options.signal) {
      if (options.signal.aborted) {
        onAbort()
      } else {
        options.signal.addEventListener('abort', onAbort, { once: true })
      }
    }

    const timer = setTimeout(
      () => {
        finish({ err: new Error('tavro-rust runtime-run exceeded host safety timeout') })
      },
      timeoutMs + cancelGraceMs + HOST_SAFETY_ALLOWANCE_MS
    )
    timer.unref?.()

    child.stdout.on('data', (chunk: Buffer) => {
      stdoutBytes += chunk.length
      if (stdoutBytes > MAX_RESPONSE_BYTES) {
        finish({ err: new Error('tavro-rust runtime-run response exceeded limit') })
        return
      }
      stdoutChunks.push(chunk)
    })

    child.stderr.on('data', (chunk: Buffer) => {
      if (stderrChunks.length < 16) {
        stderrChunks.push(chunk)
      }
    })

    child.on('error', (error) => {
      finish({ err: error })
    })

    child.on('close', (code) => {
      const stdoutText = Buffer.concat(stdoutChunks).toString('utf8').trim()
      if (code !== 0 || !stdoutText) {
        const stderrText = Buffer.concat(stderrChunks).toString('utf8').trim()
        finish({
          err: new Error(stderrText || `tavro-rust runtime-run exited with ${String(code)}`)
        })
        return
      }
      try {
        // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust runtime-run JSON schema matches ControlledProcessResult.
        finish({ ok: JSON.parse(stdoutText) as ControlledProcessResult })
      } catch (error) {
        finish({
          err: error instanceof Error ? error : new Error('Invalid JSON from runtime-run')
        })
      }
    })

    child.stdin.on('error', () => {
      /* handled by close */
    })
    child.stdin.write(`${JSON.stringify(request)}\n`)
  })
}
