import { spawnProcess } from '@tavro/process-host'
import { createPosixGroupTermination } from '@tavro/process-host/posix-group-termination'
import { forceTerminateProcessTree } from '@tavro/process-host/process-tree-termination'
import type { ChildProcess } from 'node:child_process'
import { codeServerArguments, type PreparedCodeRuntime } from './code-server-runtime'

const START_TIMEOUT_MS = 45_000
const MAX_START_OUTPUT = 16_384

const SUPERVISOR_EXIT_TIMEOUT_MS = 8_000

export type CodeServerProcess = {
  ready: Promise<string>
  stop: () => Promise<void>
  readonly pid: number | undefined
}

export function startCodeServerProcess(
  runtime: PreparedCodeRuntime,
  root: string,
  env: NodeJS.ProcessEnv,
  signal: AbortSignal,
  onExit: () => void,
  sessionId: string,
  socketPath: string,
  port = 0
): CodeServerProcess {
  const args = codeServerArguments(runtime, root, sessionId, socketPath, port)
  const child: ChildProcess = spawnProcess({
    program: runtime.program,
    args: [runtime.supervisorEntry, ...args],
    cwd: root,
    env,
    detached: process.platform !== 'win32',
    stdio: ['pipe', 'pipe', 'pipe']
  })
  let stopping: Promise<void> | undefined
  let starting = true
  let output = ''
  let rejectReady: (error: Error) => void = () => {}
  const group = createPosixGroupTermination(child, () => {})
  const exited = new Promise<number | null>((resolve) => {
    child.once('exit', (code) => resolve(code))
    child.once('error', () => resolve(null))
  })
  const stop = (): Promise<void> => {
    return (stopping ??= (async () => {
      signal.removeEventListener('abort', cancel)
      rejectReady(new Error('Opening the Code workspace was cancelled.'))
      child.stdin?.end()
      let timer: ReturnType<typeof setTimeout> | undefined
      const exitCode =
        process.platform === 'win32'
          ? 0
          : await Promise.race([
              exited,
              new Promise<null>((resolve) => {
                timer = setTimeout(() => resolve(null), SUPERVISOR_EXIT_TIMEOUT_MS)
              })
            ]).finally(() => clearTimeout(timer))
      const verified =
        process.platform === 'win32' ? await forceTerminateProcessTree(child) : await group.stop()
      if (!verified || (child.pid && exitCode !== 0)) {
        throw new Error('Could not verify that every Code server process exited.')
      }
    })())
  }
  const cancel = (): void => {
    void stop().catch((error) => console.error('[code-workbench] Shutdown failed:', error))
  }
  const ready = new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => {
      finish(new Error('The local Code server did not become ready in time.'))
    }, START_TIMEOUT_MS)
    const finish = (result: string | Error): void => {
      if (!starting) {
        return
      }
      starting = false
      clearTimeout(timer)
      output = ''
      if (result instanceof Error) {
        reject(result)
      } else {
        resolve(result)
      }
    }
    rejectReady = (error) => finish(error)
    const receive = (chunk: Buffer | string): void => {
      if (!starting) {
        return
      }
      output = `${output}${chunk.toString()}`.slice(-MAX_START_OUTPUT)
      if (port && output.includes('EADDRINUSE')) {
        finish(
          new Error(
            `The saved Code workspace address 127.0.0.1:${port} is in use. Close the other Code window or release this port, then retry.`
          )
        )
        return
      }
      const match = /HTTP server listening on (http:\/\/127\.0\.0\.1:(\d+))\b/.exec(output)
      if (match && Number(match[2]) > 0 && Number(match[2]) <= 65_535) {
        finish(
          port && Number(match[2]) !== port
            ? new Error('The Code workspace address changed unexpectedly.')
            : match[1]
        )
      }
    }
    child.stdout?.on('data', receive)
    child.stderr?.on('data', receive)
    child.once('error', () => finish(new Error('The local Code runtime could not be started.')))
    child.once('exit', () => {
      finish(new Error('The local Code runtime exited before becoming ready.'))
      if (!stopping) {
        onExit()
        cancel()
      }
    })
  })
  signal.addEventListener('abort', cancel, { once: true })
  if (signal.aborted) {
    cancel()
  }
  return {
    ready,
    stop,
    get pid() {
      return child.pid
    }
  }
}
