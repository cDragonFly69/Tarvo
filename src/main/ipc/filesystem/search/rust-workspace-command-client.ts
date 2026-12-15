import { spawnProcess } from '@tavro/process-host'
import type { PipedProcessSpawner } from '@tavro/process-host/process-spec'
import type { ChildProcess } from 'node:child_process'
import { bundledRipgrepCommandAsync } from '../../../ripgrep/bundled-ripgrep-path'
import { spawnResolvedRipgrep } from '../../../ripgrep/bundled-ripgrep-spawn'
import { stopBundledRipgrep } from '../../../ripgrep/bundled-ripgrep-stop'
import { resolveRustRuntimePath } from '../../../rust-runtime/rust-runtime-path'
import {
  classifySynchronousRipgrepSpawnFailure,
  isRipgrepMissingCwdExit,
  isRipgrepUnavailableExit,
  isRipgrepSpawnCwdUsable,
  isTransientRipgrepSpawnError,
  ripgrepMissingCwdError,
  RipgrepUnavailableError
} from '../../../../shared/ripgrep/ripgrep-process-availability'
import { observeRustWorkspaceChild, terminateRustWorkspaceChild } from './rust-workspace-child'

const CANCEL_GRACE_MS = 1_000

type WorkspaceProcess = {
  executable?: string
  rgProgram?: string
  spawn?: PipedProcessSpawner
  signal?: AbortSignal
  wslDistro?: string
  wslDistroForOutput?: string
  onSpawn?: (child: ChildProcess) => () => void
}

type Command<T> = {
  subcommand: string
  request: { rootPath: string; [key: string]: unknown }
  source: Record<string, unknown>
  maxResponseBytes: number
  safetyTimeoutMs: number
  onAbortError: (signal: AbortSignal) => Error
  onOversizeError: () => Error
  onTimeoutError: () => Error
  parseResponse: (raw: Buffer) => T
  pipe: {
    hostManaged?: boolean
    framedText?: boolean
    args: string[]
    prefix?: readonly string[]
    onStderr?: (chunk: Buffer) => void
    onTimeoutMs?: number
    complete: (
      result: T,
      code: number | null,
      signal: NodeJS.Signals | null,
      timedOut: boolean
    ) => T
  }
}

export async function runRustWorkspaceCommand<T>(
  params: WorkspaceProcess,
  command: Command<T>
): Promise<T> {
  const { signal, wslDistro } = params
  const distro = params.wslDistroForOutput ?? wslDistro
  if (signal?.aborted) {
    throw command.onAbortError(signal)
  }
  const program =
    (!distro && params.rgProgram) || (await bundledRipgrepCommandAsync(Boolean(distro)))
  if (signal?.aborted) {
    throw command.onAbortError(signal)
  }
  const piped = Boolean(distro || command.pipe.hostManaged)
  const framedText = piped && command.pipe.framedText
  // A new source tag makes old CLIs reject the request rather than silently accepting a bad tail.
  const source = piped
    ? { kind: framedText ? 'stdin_framed' : 'stdin' }
    : { ...command.source, kind: 'rg', program, waitForCancelOnStdin: true }
  const header = `${JSON.stringify({ ...command.request, wslDistroForOutput: distro, source })}\n`
  const cwd = command.request.rootPath
  const label = `Rust ${command.subcommand}`
  return new Promise((resolve, reject) => {
    const child = (params.spawn ?? spawnProcess)({
      program: params.executable ?? resolveRustRuntimePath(),
      args: [command.subcommand],
      stdio: ['pipe', 'pipe', 'pipe']
    })
    let rg: ChildProcess | undefined
    let rgExit: { code: number | null; signal: NodeJS.Signals | null } | undefined
    let release: (() => void) | undefined
    let done = false
    let closed = false
    let timedOut = false
    let outputEnded = false
    let textInputEnded = false
    let cancellation: Error | undefined
    let scanTimer: ReturnType<typeof setTimeout> | undefined
    let timer = setTimeout(() => cancel(command.onTimeoutError()), command.safetyTimeoutMs)

    function cleanup(): void {
      done = true
      clearTimeout(timer)
      clearTimeout(scanTimer)
      signal?.removeEventListener('abort', abort)
      release?.()
      if (rg) {
        if (framedText) {
          rg.stdout?.off('end', onOutputEnd)
        }
        rg.stdout?.unpipe(child.stdin)
        if (!rgExit) {
          stopBundledRipgrep(rg, Boolean(distro))
        }
      }
    }
    function fail(error: unknown): void {
      if (done) {
        return
      }
      cleanup()
      if (!closed && child.pid !== undefined) {
        terminateRustWorkspaceChild(child)
      }
      reject(signal?.aborted ? command.onAbortError(signal) : (cancellation ?? error))
    }
    function cancel(error: Error): void {
      if (done || cancellation) {
        return
      }
      if (piped || closed) {
        fail(error)
        return
      }
      // EOF gives Rust time to kill and reap the inner rg before forced termination.
      cancellation = error
      child.stdin.end()
      clearTimeout(timer)
      timer = setTimeout(() => fail(error), CANCEL_GRACE_MS)
    }
    function abort(): void {
      if (signal) {
        cancel(command.onAbortError(signal))
      }
    }
    function onOutputEnd(): void {
      outputEnded = true
      finishTextInput()
    }
    function finishTextInput(): void {
      if (
        !framedText ||
        !rgExit ||
        textInputEnded ||
        done ||
        closed ||
        child.stdin.destroyed ||
        child.stdin.writableEnded
      ) {
        return
      }
      const clean = !timedOut && !rgExit.signal && (rgExit.code === 0 || rgExit.code === 1)
      if (clean && !outputEnded) {
        return
      }
      textInputEnded = true
      // Forced termination may close the process without a readable end. Drop any late bytes.
      rg?.stdout?.unpipe(child.stdin)
      try {
        if (clean) {
          child.stdin.end('\n')
        } else {
          child.stdin.end()
        }
      } catch (error) {
        output.onStdinError(error)
      }
    }
    function complete(): void {
      if (done || !closed || (rg && !rgExit)) {
        return
      }
      try {
        const result = command.parseResponse(output.response())
        const value = rgExit
          ? command.pipe.complete(result, rgExit.code, rgExit.signal, timedOut)
          : result
        cleanup()
        resolve(value)
      } catch (error) {
        fail(error)
      }
    }
    const output = observeRustWorkspaceChild(
      child,
      command,
      () => done || Boolean(cancellation),
      cancel,
      fail
    )
    child.on('error', (error) => fail(new Error(`${label} failed to start: ${error.message}`)))
    child.once('close', (code, exitSignal) => {
      closed = true
      if (done) {
        return
      }
      if (cancellation) {
        fail(cancellation)
        return
      }
      if (exitSignal || code !== 0) {
        fail(new Error(`${label} exited with ${exitSignal ?? code}: ${output.diagnostic()}`))
        return
      }
      if (rg && !rgExit && !rg.stdout?.readableEnded) {
        rg.stdout?.unpipe(child.stdin)
        rg.stdout?.resume()
        stopBundledRipgrep(rg, Boolean(distro))
      }
      complete()
    })
    if (piped) {
      try {
        rg = spawnResolvedRipgrep(program, command.pipe.args, {
          cwd,
          wslDistro,
          wslDistroForOutput: distro,
          stdio: ['ignore', 'pipe', 'pipe']
        })
      } catch (error) {
        void classifySynchronousRipgrepSpawnFailure(error, cwd).then(fail, fail)
        return
      }
      const launcher = rg
      rg.stdout?.on('error', fail)
      if (framedText) {
        rg.stdout?.once('end', onOutputEnd)
      }
      rg.stderr?.on('error', fail)
      rg.on('error', (error) => {
        if (
          !isTransientRipgrepSpawnError(error) &&
          isRipgrepUnavailableExit(launcher, null, null)
        ) {
          void isRipgrepSpawnCwdUsable(cwd).then(
            (usable) => fail(usable ? new RipgrepUnavailableError() : ripgrepMissingCwdError(cwd)),
            fail
          )
          return
        }
        void classifySynchronousRipgrepSpawnFailure(error, cwd).then(fail, fail)
      })
      rg.once('close', (code, exitSignal) => {
        if (done || (Object.hasOwn(launcher, 'pid') && launcher.pid === undefined)) {
          return
        }
        rgExit = { code, signal: exitSignal }
        clearTimeout(scanTimer)
        if (isRipgrepMissingCwdExit(code)) {
          fail(ripgrepMissingCwdError(cwd))
          return
        }
        if (
          !timedOut &&
          isRipgrepUnavailableExit(launcher, code, exitSignal, { classifyNativeLauncherExit: true })
        ) {
          fail(new RipgrepUnavailableError())
          return
        }
        finishTextInput()
        complete()
      })
      if (command.pipe.onStderr) {
        rg.stderr?.on('data', command.pipe.onStderr)
      } else {
        rg.stderr?.resume()
      }
      if (command.pipe.onTimeoutMs !== undefined) {
        scanTimer = setTimeout(() => {
          timedOut = true
          stopBundledRipgrep(launcher, Boolean(distro))
        }, command.pipe.onTimeoutMs)
      }
    }
    try {
      release = params.onSpawn?.(rg ?? child)
      signal?.addEventListener('abort', abort, { once: true })
      if (signal?.aborted) {
        abort()
        return
      }
      child.stdin.write(header)
      // Replay primary paths as NUL records so the second pass stays within the request header cap.
      const prefix = command.pipe.prefix
      if (prefix?.length) {
        child.stdin.write(`${prefix.join('\0')}\0`)
      }
      if (rg && framedText && rg.stdout) {
        rg.stdout.pipe(child.stdin, { end: false })
      } else if (rg?.stdout) {
        rg.stdout.pipe(child.stdin)
      } else if (piped) {
        child.stdin.end()
      }
    } catch (error) {
      fail(error)
    }
  })
}
