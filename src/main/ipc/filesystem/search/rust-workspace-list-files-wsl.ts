import { spawnProcess } from '@tavro/process-host'
import type { ChildProcess, ChildProcessByStdio } from 'node:child_process'
import type { Readable, Writable } from 'node:stream'
import { FileInventoryCapacityError } from '../../../../shared/file-listing/file-inventory-budget'
import { fileListingCancellationError } from '../../../../shared/file-listing/file-listing-cancellation'
import { RipgrepFilenameError } from '../../../../shared/ripgrep/ripgrep-filename-decoder'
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
import { spawnBundledRipgrep } from '../../../ripgrep/bundled-ripgrep-spawn'
import { resolveRustRuntimePath } from '../../../rust-runtime/rust-runtime-path'
import {
  MAX_STDERR_BYTES,
  terminateRustWorkspaceChild
} from './rust-workspace-path-search-protocol'
import {
  LIST_TIMEOUT_MS,
  MAX_LIST_RESPONSE_BYTES,
  parseRustListFilesResponse,
  type RustWorkspaceListFilesParams,
  type RustWorkspaceListFilesResult
} from './rust-workspace-list-files'

export async function runWslPipedListFiles(
  params: RustWorkspaceListFilesParams
): Promise<RustWorkspaceListFilesResult> {
  const hasNameFilter = (params.nameFilterTokens?.length ?? 0) > 0
  if (!params.includeIgnored) {
    return runSingleWslPass(params, params.primaryArgs, [], undefined)
  }
  if (
    params.candidatePaths !== undefined ||
    (params.maxResults === undefined && params.maxSerializedBytes === undefined)
  ) {
    return runSingleWslPass(params, params.ignoredPassArgs, [], undefined)
  }
  const primary = await runSingleWslPass(params, params.primaryArgs, [], undefined)
  const underResults = params.maxResults === undefined || primary.files.length < params.maxResults
  const underBytes =
    params.maxSerializedBytes === undefined || primary.serializedBytes < params.maxSerializedBytes
  if (!underResults || !underBytes) {
    return primary
  }
  try {
    return await runSingleWslPass(
      params,
      params.ignoredPassArgs,
      primary.files,
      primary.serializedBytes
    )
  } catch (err: unknown) {
    if (
      !hasNameFilter ||
      params.signal?.aborted ||
      err instanceof RipgrepUnavailableError ||
      err instanceof RipgrepFilenameError ||
      err instanceof FileInventoryCapacityError
    ) {
      throw err
    }
    return primary
  }
}

function runSingleWslPass(
  params: RustWorkspaceListFilesParams,
  rgArgs: string[],
  existingFiles: readonly string[],
  existingSerializedBytes: number | undefined
): Promise<RustWorkspaceListFilesResult> {
  return new Promise((resolve, reject) => {
    const executable = params.executable ?? resolveRustRuntimePath()
    const timeoutMs = params.timeoutMs ?? LIST_TIMEOUT_MS
    let rgChild: ChildProcess
    try {
      rgChild = spawnBundledRipgrep(rgArgs, {
        cwd: params.authorizedRootPath,
        wslDistro: params.wslDistro,
        wslDistroForOutput: params.wslDistroForOutput,
        stdio: ['ignore', 'pipe', 'pipe']
      })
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
        args: ['workspace-list-files'],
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
    let rustClosed = false
    let rgErrorObserved = false
    let unavailableExitObserved = false
    let rgExitCode: number | null = null
    let rgExitSignal: NodeJS.Signals | null = null
    let rustExitCode: number | null = null
    let rustExitSignal: NodeJS.Signals | null = null

    const finish = (outcome: { ok: RustWorkspaceListFilesResult } | { err: Error }): void => {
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
      if (rustExitSignal) {
        finish({ err: new Error(`Rust workspace list-files killed by ${rustExitSignal}`) })
        return
      }
      if (rustExitCode !== 0) {
        const detail = Buffer.concat(stderrChunks).toString('utf8').trim()
        finish({
          err: new Error(
            `Rust workspace list-files exited with code ${rustExitCode}${detail ? `: ${detail}` : ''}`
          )
        })
        return
      }
      try {
        const result = parseRustListFilesResponse(
          Buffer.concat(stdoutChunks),
          params.authorizedRootPath,
          params.signal
        )
        if (result.stoppedEarly) {
          finish({ ok: result })
          return
        }
        if (rgExitSignal) {
          finish({ err: new Error(`rg killed by ${rgExitSignal}`) })
          return
        }
        if (
          rgExitCode === 0 ||
          rgExitCode === 1 ||
          (rgExitCode === 2 && result.parseablePathCount > 0)
        ) {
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
        finish({
          err: new RipgrepLaunchFailureError(`rg could not start (${error.code}); try again`)
        })
        return
      }
      if (isRipgrepUnavailableExit(rgChild, null, null)) {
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
        return
      }
      finish({ err: new Error('rg failed to start') })
    }
    const handleRgClose = (code: number | null, signal: NodeJS.Signals | null): void => {
      rgClosed = true
      rgExitCode = code
      rgExitSignal = signal
      tryComplete()
    }
    const handleRustStdout = (chunk: Buffer): void => {
      stdoutBytes += chunk.length
      if (stdoutBytes > MAX_LIST_RESPONSE_BYTES) {
        finish({ err: new FileInventoryCapacityError() })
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
      finish({ err: new Error(`Rust workspace list-files failed to start: ${error.message}`) })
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
    const timer = setTimeout(() => finish({ err: new Error('rg list timed out') }), timeoutMs)
    rgChild.stderr?.on('data', () => undefined)
    rgChild.once('error', handleRgError).once('close', handleRgClose)
    rustChild.stdout.on('data', handleRustStdout)
    rustChild.stderr.on('data', handleRustStderr)
    rustChild.stdin.on('error', handleRustStdinError)
    rustChild.once('error', handleRustError).once('close', handleRustClose)
    params.signal?.addEventListener('abort', handleAbort, { once: true })
    if (params.signal?.aborted) {
      handleAbort()
      return
    }
    rustChild.stdin.write(
      `${JSON.stringify({
        rootPath: params.authorizedRootPath,
        excludePathPrefixes: params.excludePathPrefixes,
        wslDistroForOutput: params.wslDistroForOutput,
        maxResults: params.maxResults,
        maxSerializedBytes: params.maxSerializedBytes,
        maxInventoryBytes: params.maxInventoryBytes,
        candidatePaths: params.candidatePaths,
        nameFilterTokens: params.nameFilterTokens ?? [],
        existingFiles,
        existingSerializedBytes,
        source: { kind: 'stdin' }
      })}\n`
    )
    rgChild.stdout?.pipe(rustChild.stdin)
  })
}
