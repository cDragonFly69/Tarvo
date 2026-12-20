import { spawnProcess } from '@tavro/process-host'
import type { ChildProcess, ChildProcessByStdio } from 'node:child_process'
import type { Readable, Writable } from 'node:stream'
import { abortSignalReason } from '../../shared/concurrency/abort-signal-reason'
import type { SearchResult } from '../../shared/file-search/code-search-types'
import { SEARCH_TIMEOUT_MS } from '../../shared/file-search/text-search'
import {
  absorbPendingRipgrepSpawnError,
  classifySynchronousRipgrepSpawnFailure,
  isRipgrepMissingCwdExit,
  isRipgrepSpawnCwdUsable,
  isRipgrepUnavailableExit,
  isTransientRipgrepSpawnError,
  ripgrepMissingCwdError
} from '../../shared/ripgrep/ripgrep-process-availability'
import { RipgrepSearchDiagnostics } from '../../shared/ripgrep/ripgrep-search-diagnostics'
import {
  MAX_STDERR_BYTES,
  terminateRustWorkspaceChild
} from '../ipc/filesystem/search/rust-workspace-path-search-protocol'
import { resolveRustRuntimePath } from '../rust-runtime/rust-runtime-path'
import { bundledRipgrepUnavailableError } from './bundled-ripgrep-path'
import { spawnBundledRipgrep } from './bundled-ripgrep-spawn'
import { stopBundledRipgrep } from './bundled-ripgrep-stop'
import {
  MAX_TEXT_SEARCH_RESPONSE_BYTES,
  parseRustTextSearchResponse,
  type RustWorkspaceTextSearchParams
} from './rust-workspace-text-search'

export function runWslPipedTextSearch(
  params: RustWorkspaceTextSearchParams,
  rgArgs: string[],
  maxResults: number
): Promise<SearchResult> {
  return new Promise((resolve, reject) => {
    const executable = params.executable ?? resolveRustRuntimePath()
    const timeoutMs = params.timeoutMs ?? SEARCH_TIMEOUT_MS
    let rgChild: ChildProcess
    try {
      rgChild = spawnBundledRipgrep(rgArgs, {
        cwd: params.rootPath,
        wslDistro: params.wslDistro,
        wslDistroForOutput: params.wslDistroForOutput,
        stdio: ['ignore', 'pipe', 'pipe']
      })
    } catch (error) {
      void classifySynchronousRipgrepSpawnFailure(error, params.rootPath).then(reject, reject)
      return
    }

    let rustChild: ChildProcessByStdio<Writable, Readable, Readable>
    try {
      rustChild = (params.spawn ?? spawnProcess)({
        program: executable,
        args: ['workspace-search-text'],
        stdio: ['pipe', 'pipe', 'pipe']
      })
    } catch (error) {
      stopBundledRipgrep(rgChild, Boolean(params.wslDistroForOutput))
      reject(error instanceof Error ? error : new Error(String(error)))
      return
    }

    const releaseChild = params.onSpawn(rgChild)
    const diagnostics = new RipgrepSearchDiagnostics()
    const stdoutChunks: Buffer[] = []
    let stdoutBytes = 0
    const stderrChunks: Buffer[] = []
    let stderrBytes = 0
    let done = false
    let timedOut = false
    let rgClosed = false
    let rgExitCode: number | null = null
    let rgExitSignal: NodeJS.Signals | null = null
    let rustClosed = false
    let rustExitCode: number | null = null
    let rustExitSignal: NodeJS.Signals | null = null
    let rgErrorObserved = false
    let unavailableExitObserved = false

    const finish = (outcome: { ok: SearchResult } | { err: Error }): void => {
      if (done) {
        return
      }
      done = true
      releaseChild()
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
        stopBundledRipgrep(rgChild, Boolean(params.wslDistroForOutput))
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
        finish({ err: ripgrepMissingCwdError(params.rootPath) })
        return
      }
      if (
        isRipgrepUnavailableExit(rgChild, rgExitCode, rgExitSignal, {
          classifyNativeLauncherExit: true
        })
      ) {
        unavailableExitObserved = true
        finish({ err: bundledRipgrepUnavailableError() })
        return
      }
      if (rustExitSignal) {
        finish({ err: new Error(`Rust workspace text search killed by ${rustExitSignal}`) })
        return
      }
      if (rustExitCode !== 0) {
        const detail = Buffer.concat(stderrChunks).toString('utf8').trim()
        finish({
          err: new Error(
            `Rust workspace text search exited with code ${rustExitCode}${detail ? `: ${detail}` : ''}`
          )
        })
        return
      }
      try {
        const result = parseRustTextSearchResponse(
          Buffer.concat(stdoutChunks),
          params.rootPath,
          params.signal
        )
        if (timedOut) {
          finish({ ok: { ...result, truncated: true } })
          return
        }
        const acc = {
          fileMap: new Map(),
          totalMatches: result.totalMatches,
          truncated: result.truncated
        }
        const failure = diagnostics.failure(rgExitCode ?? -1, rgExitSignal, acc)
        if (failure) {
          finish({ err: failure })
        } else {
          finish({ ok: { ...result, truncated: acc.truncated } })
        }
      } catch (error) {
        finish({ err: error instanceof Error ? error : new Error(String(error)) })
      }
    }

    const handleAbort = (): void => {
      finish({ err: abortSignalReason(params.signal!) })
    }
    const handleRgError = (error: NodeJS.ErrnoException): void => {
      rgErrorObserved = true
      if (isTransientRipgrepSpawnError(error)) {
        finish({ err: new Error(`rg could not start (${error.code}); try again`) })
        return
      }
      if (isRipgrepUnavailableExit(rgChild, null, null)) {
        rgChild.off('close', handleRgClose)
        void isRipgrepSpawnCwdUsable(params.rootPath)
          .catch(() => true)
          .then((usable) => {
            finish({
              err: usable
                ? bundledRipgrepUnavailableError()
                : ripgrepMissingCwdError(params.rootPath)
            })
          })
        return
      }
      finish({ err: error })
    }
    const handleRgClose = (code: number | null, signal: NodeJS.Signals | null): void => {
      rgClosed = true
      rgExitCode = code
      rgExitSignal = signal
      tryComplete()
    }
    const handleRustStdout = (chunk: Buffer): void => {
      stdoutBytes += chunk.length
      if (stdoutBytes > MAX_TEXT_SEARCH_RESPONSE_BYTES) {
        finish({ err: new Error('Rust workspace text search output exceeded 16 MiB limit') })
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
      finish({ err: new Error(`Rust workspace text search failed to start: ${error.message}`) })
    }
    const handleRustClose = (code: number | null, signal: NodeJS.Signals | null): void => {
      rustClosed = true
      rustExitCode = code
      rustExitSignal = signal
      if (!rgClosed) {
        stopBundledRipgrep(rgChild, Boolean(params.wslDistroForOutput))
      }
      tryComplete()
    }

    const timer = setTimeout(() => {
      timedOut = true
      stopBundledRipgrep(rgChild, Boolean(params.wslDistroForOutput))
    }, timeoutMs)

    rgChild.stderr?.on('data', (chunk: Buffer) => {
      diagnostics.append(chunk)
    })
    rgChild.once('error', handleRgError)
    rgChild.once('close', handleRgClose)
    rustChild.stdout.on('data', handleRustStdout)
    rustChild.stderr.on('data', handleRustStderr)
    rustChild.stdin.on('error', handleRustStdinError)
    rustChild.once('error', handleRustError)
    rustChild.once('close', handleRustClose)
    params.signal?.addEventListener('abort', handleAbort, { once: true })

    if (params.signal?.aborted) {
      handleAbort()
      return
    }

    const requestLine = `${JSON.stringify({
      rootPath: params.rootPath,
      resultRootPath: params.resultRootPath,
      maxResults,
      wslDistroForOutput: params.wslDistroForOutput,
      skippablePathOsErrors: [],
      source: { kind: 'stdin' }
    })}\n`
    rustChild.stdin.write(requestLine)
    rgChild.stdout?.pipe(rustChild.stdin)
  })
}
