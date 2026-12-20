import { spawnProcess } from '@tavro/process-host'
import type { PipedProcessSpawner } from '@tavro/process-host/process-spec'
import type { ChildProcess, ChildProcessByStdio } from 'node:child_process'
import type { Readable, Writable } from 'node:stream'
import {
  MAX_STDERR_BYTES,
  terminateRustWorkspaceChild
} from './rust-workspace-path-search-protocol'

export type RunLocalRustWorkspaceCommandParams<T> = {
  subcommand: string
  label: string
  executable: string
  request: Record<string, unknown>
  maxResponseBytes: number
  safetyTimeoutMs: number
  signal?: AbortSignal
  spawn?: PipedProcessSpawner
  onSpawn?: (child: ChildProcess) => () => void
  onAbortError: (signal: AbortSignal) => Error
  onOversizeError: () => Error
  onTimeoutOutcome: () => { ok: T } | { err: Error }
  unrefTimer?: boolean
  parseResponse: (rawStdout: Buffer) => T
}

export function runLocalRustWorkspaceCommand<T>(
  params: RunLocalRustWorkspaceCommandParams<T>
): Promise<T> {
  return new Promise((resolve, reject) => {
    let child: ChildProcessByStdio<Writable, Readable, Readable>
    try {
      child = (params.spawn ?? spawnProcess)({
        program: params.executable,
        args: [params.subcommand],
        stdio: ['pipe', 'pipe', 'pipe']
      })
    } catch (error) {
      reject(error instanceof Error ? error : new Error(String(error)))
      return
    }

    const releaseChild = params.onSpawn?.(child)
    const stdoutChunks: Buffer[] = []
    let stdoutBytes = 0
    const stderrChunks: Buffer[] = []
    let stderrBytes = 0
    let done = false

    const finish = (outcome: { ok: T } | { err: Error }): void => {
      if (done) {
        return
      }
      done = true
      releaseChild?.()
      clearTimeout(timer)
      params.signal?.removeEventListener('abort', handleAbort)
      child.stdout.off('data', handleStdout)
      child.stderr.off('data', handleStderr)
      child.stdin.off('error', handleStdinError)
      child.off('error', handleError)
      child.off('close', handleClose)
      if ('err' in outcome) {
        terminateRustWorkspaceChild(child)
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

    const handleAbort = (): void => {
      finish({ err: params.onAbortError(params.signal!) })
    }
    const handleStdout = (chunk: Buffer): void => {
      stdoutBytes += chunk.length
      if (stdoutBytes > params.maxResponseBytes) {
        finish({ err: params.onOversizeError() })
        return
      }
      stdoutChunks.push(chunk)
    }
    const handleStderr = (chunk: Buffer): void => {
      if (stderrBytes < MAX_STDERR_BYTES) {
        const remaining = MAX_STDERR_BYTES - stderrBytes
        stderrChunks.push(chunk.subarray(0, remaining))
        stderrBytes += Math.min(chunk.length, remaining)
      }
    }
    const handleStdinError = (error: NodeJS.ErrnoException): void => {
      if (error.code !== 'EPIPE') {
        finish({ err: error })
      }
    }
    const handleError = (error: Error): void => {
      finish({ err: new Error(`${params.label} failed to start: ${error.message}`) })
    }
    const handleClose = (code: number | null, signal: NodeJS.Signals | null): void => {
      if (params.signal?.aborted) {
        finish({ err: params.onAbortError(params.signal) })
        return
      }
      if (signal) {
        finish({ err: new Error(`${params.label} killed by ${signal}`) })
        return
      }
      if (code !== 0) {
        const detail = Buffer.concat(stderrChunks).toString('utf8').trim()
        finish({
          err: new Error(`${params.label} exited with code ${code}${detail ? `: ${detail}` : ''}`)
        })
        return
      }
      try {
        finish({ ok: params.parseResponse(Buffer.concat(stdoutChunks)) })
      } catch (error) {
        finish({ err: error instanceof Error ? error : new Error(String(error)) })
      }
    }

    const timer = setTimeout(() => {
      finish(params.onTimeoutOutcome())
    }, params.safetyTimeoutMs)
    if (params.unrefTimer) {
      timer.unref?.()
    }

    child.stdout.on('data', handleStdout)
    child.stderr.on('data', handleStderr)
    child.stdin.on('error', handleStdinError)
    child.once('error', handleError)
    child.once('close', handleClose)
    params.signal?.addEventListener('abort', handleAbort, { once: true })

    if (params.signal?.aborted) {
      handleAbort()
      return
    }

    child.stdin.write(`${JSON.stringify(params.request)}\n`)
  })
}
