import { spawnProcess } from '@tavro/process-host'
import type { ChildProcess, ChildProcessByStdio } from 'node:child_process'
import type { Readable, Writable } from 'node:stream'
import { abortSignalReason } from '../../../../shared/concurrency/abort-signal-reason'
import type { MarkdownDocument } from '../../../../shared/file-listing/file-document'
import { MarkdownDocumentListingCapacityError } from '../../../../shared/file-listing/markdown-document-listing-limits'
import {
  absorbPendingRipgrepSpawnError,
  classifySynchronousRipgrepSpawnFailure,
  isRipgrepMissingCwdExit,
  isRipgrepUnavailableExit,
  killSpawnedRipgrepProcess,
  ripgrepMissingCwdError,
  RipgrepUnavailableError
} from '../../../../shared/ripgrep/ripgrep-process-availability'
import { spawnBundledRipgrep } from '../../../ripgrep/bundled-ripgrep-spawn'
import { stopBundledRipgrep } from '../../../ripgrep/bundled-ripgrep-stop'
import { resolveRustRuntimePath } from '../../../rust-runtime/rust-runtime-path'
import {
  MAX_STDERR_BYTES,
  terminateRustWorkspaceChild
} from './rust-workspace-path-search-protocol'
import {
  MARKDOWN_DOCUMENT_LISTING_ARGS,
  MARKDOWN_LISTING_TIMEOUT_MS,
  MAX_MARKDOWN_RESPONSE_BYTES,
  parseRustMarkdownListingResponse,
  type RustWorkspaceMarkdownListingParams
} from './rust-workspace-markdown-listing'

export function runWslPipedMarkdownListing(
  params: RustWorkspaceMarkdownListingParams
): Promise<MarkdownDocument[]> {
  return new Promise((resolve, reject) => {
    const executable = params.executable ?? resolveRustRuntimePath()
    const timeoutMs = params.timeoutMs ?? MARKDOWN_LISTING_TIMEOUT_MS
    let rgChild: ChildProcess
    try {
      rgChild = spawnBundledRipgrep(params.rgArgs ?? MARKDOWN_DOCUMENT_LISTING_ARGS, {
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
        args: ['workspace-list-markdown'],
        stdio: ['pipe', 'pipe', 'pipe']
      })
    } catch (error) {
      stopBundledRipgrep(rgChild, Boolean(params.wslDistroForOutput))
      reject(error instanceof Error ? error : new Error(String(error)))
      return
    }

    const stdoutChunks: Buffer[] = []
    let stdoutBytes = 0
    const stderrChunks: Buffer[] = []
    let stderrBytes = 0
    let rgStderr = ''
    let done = false
    let rgClosed = false
    let rgExitCode: number | null = null
    let rgExitSignal: NodeJS.Signals | null = null
    let rustClosed = false
    let rustExitCode: number | null = null
    let rustExitSignal: NodeJS.Signals | null = null
    let rgErrorObserved = false
    let unavailableExitObserved = false

    const finish = (outcome: { ok: MarkdownDocument[] } | { err: Error }): void => {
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
        finish({ err: new RipgrepUnavailableError() })
        return
      }
      if (rustExitSignal) {
        finish({ err: new Error(`Rust workspace list-markdown killed by ${rustExitSignal}`) })
        return
      }
      if (rustExitCode !== 0) {
        const detail = Buffer.concat(stderrChunks).toString('utf8').trim()
        finish({
          err: new Error(
            `Rust workspace list-markdown exited with code ${rustExitCode}${detail ? `: ${detail}` : ''}`
          )
        })
        return
      }
      try {
        const documents = parseRustMarkdownListingResponse(
          Buffer.concat(stdoutChunks),
          params.rootPath,
          params.signal
        )
        const allowPartial = params.allowPartialListing ?? true
        if (
          rgExitSignal ||
          (rgExitCode !== 0 &&
            rgExitCode !== 1 &&
            !(rgExitCode === 2 && allowPartial && documents.length > 0))
        ) {
          finish({
            err: new Error(
              `Markdown document listing failed (${rgExitSignal ?? rgExitCode}): ${rgStderr.trim()}`
            )
          })
          return
        }
        finish({ ok: documents })
      } catch (error) {
        finish({ err: error instanceof Error ? error : new Error(String(error)) })
      }
    }

    const handleAbort = (): void => {
      finish({ err: abortSignalReason(params.signal!) })
    }
    const handleRgError = (error: Error): void => {
      rgErrorObserved = true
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
      if (stdoutBytes > MAX_MARKDOWN_RESPONSE_BYTES) {
        finish({ err: new MarkdownDocumentListingCapacityError() })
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
      finish({ err: new Error(`Rust workspace list-markdown failed to start: ${error.message}`) })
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
      finish({ err: new Error('Markdown document listing timed out') })
    }, timeoutMs)
    timer.unref?.()

    rgChild.stderr?.setEncoding('utf8')
    rgChild.stderr?.on('data', (chunk: string) => {
      rgStderr = (rgStderr + chunk).slice(0, 4096)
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
      wslDistroForOutput: params.wslDistroForOutput,
      allowPartialListing: params.allowPartialListing ?? true,
      maxDocuments: params.maxDocuments,
      maxMetadataBytes: params.maxMetadataBytes,
      maxPathBytes: params.maxPathBytes,
      source: { kind: 'stdin' }
    })}\n`
    rustChild.stdin.write(requestLine)
    rgChild.stdout?.pipe(rustChild.stdin)
  })
}
