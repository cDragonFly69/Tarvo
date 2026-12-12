import { spawnProcess } from '@tavro/process-host'
import type { ChildProcessByStdio } from 'node:child_process'
import type { Readable, Writable } from 'node:stream'
import { fileListingCancellationError } from '../../../../shared/file-listing/file-listing-cancellation'
import { bundledRipgrepCommandAsync } from '../../../ripgrep/bundled-ripgrep-path'
import { resolveRustRuntimePath } from '../../../rust-runtime/rust-runtime-path'
import {
  HOST_SAFETY_TIMEOUT_MS,
  MAX_RESPONSE_BYTES,
  MAX_STDERR_BYTES,
  parseRustWorkspacePathSearchResponse,
  SEARCH_TIMEOUT_MS,
  terminateRustWorkspaceChild,
  type RustWorkspacePathSearchParams,
  type RustWorkspacePathSearchResult
} from './rust-workspace-path-search-protocol'
import { runWslPipedRustPathSearch } from './rust-workspace-path-search-wsl'

export type {
  RustWorkspacePathSearchParams,
  RustWorkspacePathSearchResult
} from './rust-workspace-path-search-protocol'

const CANCEL_GRACE_MS = 1_000

export async function runRustWorkspacePathSearch(
  params: RustWorkspacePathSearchParams
): Promise<RustWorkspacePathSearchResult> {
  if (params.signal?.aborted) {
    throw fileListingCancellationError(params.signal)
  }
  const wsl = Boolean(params.wslDistro || params.wslDistroForOutput)
  const command =
    (!wsl && params.rgProgram) ||
    (await bundledRipgrepCommandAsync(Boolean(params.wslDistroForOutput)))
  if (params.signal?.aborted) {
    throw fileListingCancellationError(params.signal)
  }
  return wsl ? runWslPipedRustPathSearch(params, command) : runLocalRustPathSearch(params, command)
}

function runLocalRustPathSearch(
  params: RustWorkspacePathSearchParams,
  rgProgram: string
): Promise<RustWorkspacePathSearchResult> {
  return new Promise((resolve, reject) => {
    const executable = params.executable ?? resolveRustRuntimePath()
    const timeoutMs = params.timeoutMs ?? SEARCH_TIMEOUT_MS
    let child: ChildProcessByStdio<Writable, Readable, Readable>
    try {
      child = (params.spawn ?? spawnProcess)({
        program: executable,
        args: ['workspace-search-paths'],
        stdio: ['pipe', 'pipe', 'pipe']
      })
    } catch (error) {
      reject(error instanceof Error ? error : new Error(String(error)))
      return
    }

    const stdoutChunks: Buffer[] = []
    let stdoutBytes = 0
    const stderrChunks: Buffer[] = []
    let stderrBytes = 0
    let done = false

    const finish = (outcome: { ok: RustWorkspacePathSearchResult } | { err: Error }): void => {
      if (done) {
        return
      }
      done = true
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
      // EOF lets Rust kill and reap rg before the host terminates Rust itself.
      child.stdin.end()
      clearTimeout(timer)
      timer = setTimeout(() => {
        finish({ err: fileListingCancellationError(params.signal) })
      }, CANCEL_GRACE_MS)
    }

    const handleStdout = (chunk: Buffer): void => {
      stdoutBytes += chunk.length
      if (stdoutBytes > MAX_RESPONSE_BYTES) {
        finish({ err: new Error('Rust workspace path search output exceeded 8 MiB limit') })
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
      finish({ err: new Error(`Rust workspace path search failed to start: ${error.message}`) })
    }

    const handleClose = (code: number | null, signal: NodeJS.Signals | null): void => {
      if (params.signal?.aborted) {
        finish({ err: fileListingCancellationError(params.signal) })
        return
      }
      if (signal) {
        finish({ err: new Error(`Rust workspace path search killed by ${signal}`) })
        return
      }
      if (code !== 0) {
        const detail = Buffer.concat(stderrChunks).toString('utf8').trim()
        finish({
          err: new Error(
            `Rust workspace path search exited with code ${code}${detail ? `: ${detail}` : ''}`
          )
        })
        return
      }
      try {
        const result = parseRustWorkspacePathSearchResponse(
          Buffer.concat(stdoutChunks),
          params.authorizedRootPath,
          params.signal
        )
        finish({ ok: result })
      } catch (error) {
        finish({ err: error instanceof Error ? error : new Error(String(error)) })
      }
    }

    let timer = setTimeout(
      () => {
        finish({ err: new Error('rg file-path search timed out') })
      },
      Math.max(timeoutMs + 2_000, HOST_SAFETY_TIMEOUT_MS)
    )

    child.stdout.on('data', handleStdout)
    child.stderr.on('data', handleStderr)
    child.stdin.on('error', handleStdinError)
    child.once('error', handleError)
    child.once('close', handleClose)
    params.signal?.addEventListener('abort', handleAbort, { once: true })

    const requestLine = `${JSON.stringify({
      rootPath: params.authorizedRootPath,
      query: params.query,
      limit: params.limit,
      excludePathPrefixes: params.excludePathPrefixes,
      maxPathBytes: params.maxPathBytes,
      timeoutMs,
      source: {
        kind: 'rg',
        program: rgProgram,
        args: params.rgArgs,
        waitForCancelOnStdin: true
      }
    })}\n`
    // Keep stdin open so destroying it on AbortSignal immediately terminates the inner rg child.
    child.stdin.write(requestLine)
    if (params.signal?.aborted) {
      handleAbort()
    }
  })
}
