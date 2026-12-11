import { spawnProcess } from '@tavro/process-host'
import type { ChildProcess, ChildProcessByStdio } from 'node:child_process'
import type { Readable, Writable } from 'node:stream'
import { fileListingCancellationError } from '../../../../shared/file-listing/file-listing-cancellation'
import {
  absorbPendingRipgrepSpawnError,
  classifySynchronousRipgrepSpawnFailure,
  isRipgrepMissingCwdExit,
  isRipgrepSpawnCwdUsable,
  isRipgrepUnavailableExit,
  isTransientRipgrepSpawnError,
  killSpawnedRipgrepProcess,
  ripgrepMissingCwdError,
  RipgrepLaunchFailureError,
  RipgrepUnavailableError
} from '../../../../shared/ripgrep/ripgrep-process-availability'
import { prepareBundledRipgrepSpawn } from '../../../ripgrep/bundled-ripgrep-spawn'
import { resolveRustRuntimePath } from '../../../rust-runtime/rust-runtime-path'
import {
  MAX_RESPONSE_BYTES,
  MAX_STDERR_BYTES,
  parseRustWorkspacePathSearchResponse,
  SEARCH_TIMEOUT_MS,
  terminateRustWorkspaceChild,
  type RustWorkspacePathSearchParams,
  type RustWorkspacePathSearchResult
} from './rust-workspace-path-search-protocol'

export async function runWslPipedRustPathSearch(
  params: RustWorkspacePathSearchParams
): Promise<RustWorkspacePathSearchResult> {
  const spawnRipgrep = await prepareBundledRipgrepSpawn(
    {
      cwd: params.authorizedRootPath,
      wslDistro: params.wslDistro,
      wslDistroForOutput: params.wslDistroForOutput,
      stdio: ['ignore', 'pipe', 'pipe']
    },
    params.signal,
    fileListingCancellationError
  )
  if (params.signal?.aborted) {
    throw fileListingCancellationError(params.signal)
  }
  return new Promise((resolve, reject) => {
    const executable = params.executable ?? resolveRustRuntimePath()
    const timeoutMs = params.timeoutMs ?? SEARCH_TIMEOUT_MS
    let rgChild: ChildProcess
    try {
      rgChild = spawnRipgrep(params.rgArgs)
    } catch (error) {
      void classifySynchronousRipgrepSpawnFailure(error, params.authorizedRootPath).then(
        reject,
        reject
      )
      return
    }

    let rustChild: ChildProcessByStdio<Writable, Readable, Readable>
    try {
      rustChild = (params.spawn ?? spawnProcess)({
        program: executable,
        args: ['workspace-search-paths'],
        stdio: ['pipe', 'pipe', 'pipe']
      })
    } catch (error) {
      killSpawnedRipgrepProcess(rgChild)
      reject(error instanceof Error ? error : new Error(String(error)))
      return
    }

    const stdoutChunks: Buffer[] = []
    let stdoutBytes = 0
    const stderrChunks: Buffer[] = []
    let stderrBytes = 0
    let done = false
    let rgClosed = false
    let rgExitCode: number | null = null
    let rgExitSignal: NodeJS.Signals | null = null
    let rustClosed = false
    let rustExitCode: number | null = null
    let rustExitSignal: NodeJS.Signals | null = null
    let rgErrorObserved = false
    let unavailableExitObserved = false

    const finish = (outcome: { ok: RustWorkspacePathSearchResult } | { err: Error }): void => {
      if (done) {
        return
      }
      done = true
      clearTimeout(timer)
      params.signal?.removeEventListener('abort', handleAbort)
      rgChild.stdout?.unpipe(rustChild.stdin)
      rgChild.off('error', handleRgError)
      rgChild.off('close', handleRgClose)
      rustChild.stdout.off('data', handleRustStdout)
      rustChild.stderr.off('data', handleRustStderr)
      rustChild.stdin.off('error', handleRustStdinError)
      rustChild.off('error', handleRustError)
      rustChild.off('close', handleRustClose)
      absorbPendingRipgrepSpawnError(rgChild, {
        errorObserved: rgErrorObserved,
        unavailableExitObserved
      })
      if ('err' in outcome) {
        killSpawnedRipgrepProcess(rgChild)
        terminateRustWorkspaceChild(rustChild)
        reject(outcome.err)
      } else {
        resolve(outcome.ok)
      }
    }

    const tryComplete = (): void => {
      if (!rgClosed || !rustClosed) {
        return
      }
      if (isRipgrepMissingCwdExit(rgExitCode)) {
        finish({ err: ripgrepMissingCwdError(params.authorizedRootPath) })
        return
      }
      if (
        isRipgrepUnavailableExit(rgChild, rgExitCode, rgExitSignal, {
          classifyNativeLauncherExit: true
        })
      ) {
        unavailableExitObserved = true
        finish({ err: new RipgrepUnavailableError() })
        return
      }
      if (rgExitSignal) {
        finish({ err: new Error(`rg killed by ${rgExitSignal}`) })
        return
      }
      if (rustExitSignal) {
        finish({ err: new Error(`Rust workspace path search killed by ${rustExitSignal}`) })
        return
      }
      if (rustExitCode !== 0) {
        const detail = Buffer.concat(stderrChunks).toString('utf8').trim()
        finish({
          err: new Error(
            `Rust workspace path search exited with code ${rustExitCode}${detail ? `: ${detail}` : ''}`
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
        if (rgExitCode === 0 || rgExitCode === 1 || (rgExitCode === 2 && result.totalCount > 0)) {
          finish({ ok: result })
        } else {
          finish({ err: new Error(`rg exited with code ${rgExitCode}`) })
        }
      } catch (error) {
        finish({ err: error instanceof Error ? error : new Error(String(error)) })
      }
    }

    const handleAbort = (): void => {
      finish({ err: fileListingCancellationError(params.signal) })
    }

    const handleRgError = (error: NodeJS.ErrnoException): void => {
      rgErrorObserved = true
      if (isTransientRipgrepSpawnError(error)) {
        finish({ err: new RipgrepLaunchFailureError(`rg failed to start (${error.code})`) })
        return
      }
      if (!isRipgrepUnavailableExit(rgChild, null, null)) {
        finish({ err: new Error(`rg failed to start${error.code ? ` (${error.code})` : ''}`) })
        return
      }
      rgChild.off('close', handleRgClose)
      void isRipgrepSpawnCwdUsable(params.authorizedRootPath)
        .catch(() => true)
        .then((usable) => {
          finish({
            err: usable
              ? new RipgrepUnavailableError()
              : ripgrepMissingCwdError(params.authorizedRootPath)
          })
        })
    }

    const handleRgClose = (code: number | null, signal: NodeJS.Signals | null): void => {
      rgClosed = true
      rgExitCode = code
      rgExitSignal = signal
      tryComplete()
    }

    const handleRustStdout = (chunk: Buffer): void => {
      stdoutBytes += chunk.length
      if (stdoutBytes > MAX_RESPONSE_BYTES) {
        finish({ err: new Error('Rust workspace path search output exceeded 8 MiB limit') })
        return
      }
      stdoutChunks.push(chunk)
    }

    const handleRustStderr = (chunk: Buffer): void => {
      if (stderrBytes < MAX_STDERR_BYTES) {
        const remaining = MAX_STDERR_BYTES - stderrBytes
        stderrChunks.push(chunk.subarray(0, remaining))
        stderrBytes += Math.min(chunk.length, remaining)
      }
    }

    const handleRustStdinError = (error: NodeJS.ErrnoException): void => {
      if (error.code !== 'EPIPE') {
        finish({ err: error })
      }
    }

    const handleRustError = (error: Error): void => {
      finish({ err: new Error(`Rust workspace path search failed to start: ${error.message}`) })
    }

    const handleRustClose = (code: number | null, signal: NodeJS.Signals | null): void => {
      rustClosed = true
      rustExitCode = code
      rustExitSignal = signal
      if (!rgClosed) {
        killSpawnedRipgrepProcess(rgChild)
      }
      tryComplete()
    }

    const timer = setTimeout(() => {
      finish({ err: new Error('rg file-path search timed out') })
    }, timeoutMs)

    rgChild.stderr?.resume()
    rgChild.once('error', handleRgError)
    rgChild.once('close', handleRgClose)
    rustChild.stdout.on('data', handleRustStdout)
    rustChild.stderr.on('data', handleRustStderr)
    rustChild.stdin.on('error', handleRustStdinError)
    rustChild.once('error', handleRustError)
    rustChild.once('close', handleRustClose)
    params.signal?.addEventListener('abort', handleAbort, { once: true })

    const header = `${JSON.stringify({
      rootPath: params.authorizedRootPath,
      query: params.query,
      limit: params.limit,
      excludePathPrefixes: params.excludePathPrefixes,
      wslDistroForOutput: params.wslDistroForOutput,
      maxPathBytes: params.maxPathBytes,
      source: { kind: 'stdin' }
    })}\n`
    rustChild.stdin.write(header)
    rgChild.stdout?.pipe(rustChild.stdin)

    if (params.signal?.aborted) {
      handleAbort()
    }
  })
}
