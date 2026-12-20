import { access } from 'node:fs/promises'
import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { spawnProcess } from '@tavro/process-host'
import { resolveRustRuntimePath } from '../rust-runtime/rust-runtime-path'

const MAX_STDERR_BYTES = 8192
const START_TIMEOUT_MS = 15_000
const CLOSE_TIMEOUT_MS = 2000

export type RustBridgeRoute = {
  id: string
  token: string
  mode: 'native' | 'delegate'
  app: string
  protocol: string
  routeProtocol: string
  baseURL: string
  key: string
  bearer: boolean
  customHeaders: Record<string, string>
  delegateBaseURL: string
  delegateSecret: string
  proxyURL?: string
  proxyBypass?: string
}

type BridgeOptions = { executable?: string }

/** Supervises the `tavro-rust models-ccswitch-bridge` loopback data plane with no Node fallback. */
export class RustCcSwitchBridgeProcess {
  private child: ChildProcessWithoutNullStreams | undefined
  private failureError: Error | null = null
  private originValue: string | undefined

  constructor(private readonly options: BridgeOptions = {}) {}

  get origin(): string | undefined {
    return this.originValue
  }

  get failure(): Error | null {
    return this.failureError
  }

  async start(): Promise<string> {
    const executable = this.options.executable ?? resolveRustRuntimePath()
    try {
      await access(executable)
    } catch (cause) {
      throw new Error(
        `tavro-rust models-ccswitch-bridge binary was not found at ${executable}; Rust forwarding is required.`,
        { cause }
      )
    }
    let child: ChildProcessWithoutNullStreams
    try {
      child = spawnProcess({
        program: executable,
        args: ['models-ccswitch-bridge'],
        stdio: ['pipe', 'pipe', 'pipe']
      })
    } catch (error) {
      throw new Error(
        `tavro-rust models-ccswitch-bridge failed to launch (${executable}): ${error instanceof Error ? error.message : String(error)}`
      )
    }
    this.child = child
    this.failureError = null
    let stderr = ''
    child.stderr.on('error', () => undefined)
    child.stderr.on('data', (chunk: Buffer) => {
      if (stderr.length < MAX_STDERR_BYTES) {
        stderr = (stderr + chunk.toString('utf8')).slice(0, MAX_STDERR_BYTES)
      }
    })
    child.stdin.on('error', () => undefined)
    let stdoutBuffer = ''
    const port = await new Promise<number>((resolve, reject) => {
      let settled = false
      const fail = (message: string): void => {
        if (settled) {
          return
        }
        settled = true
        cleanup()
        const detail = stderr.trim()
        reject(
          new Error(
            `tavro-rust models-ccswitch-bridge failed to start: ${message}${detail ? `: ${detail}` : ''}`
          )
        )
      }
      const timeout = setTimeout(() => fail('startup timed out'), START_TIMEOUT_MS)
      const cleanup = (): void => {
        clearTimeout(timeout)
        child.stdout.off('data', onStdout)
        child.off('error', onError)
        child.off('exit', onExit)
      }
      const onStdout = (chunk: Buffer): void => {
        stdoutBuffer += chunk.toString('utf8')
        for (;;) {
          const newline = stdoutBuffer.indexOf('\n')
          if (newline === -1) {
            break
          }
          const line = stdoutBuffer.slice(0, newline).trim()
          stdoutBuffer = stdoutBuffer.slice(newline + 1)
          if (!line) {
            continue
          }
          const readyPort = parseReadyPort(line)
          if (readyPort !== undefined) {
            if (!settled) {
              settled = true
              cleanup()
              resolve(readyPort)
            }
            continue
          }
          fail(`unexpected output from tavro-rust models-ccswitch-bridge: ${line.slice(0, 256)}`)
          return
        }
      }
      const onError = (error: Error): void => fail(error.message)
      const onExit = (code: number | null, signal: NodeJS.Signals | null): void => {
        fail(`process exited (${code ?? signal ?? 'unknown'})`)
      }
      child.stdout.on('data', onStdout)
      child.once('error', onError)
      child.once('exit', onExit)
    }).catch((error) => {
      try {
        child.kill('SIGKILL')
      } catch {
        // Process already exited.
      }
      this.child = undefined
      throw error instanceof Error ? error : new Error(String(error))
    })
    child.stdout.removeAllListeners('data')
    child.stdout.on('error', () => undefined)
    child.stdout.on('data', () => undefined)
    child.on('exit', (code, signal) => {
      if (this.child === child) {
        const detail = stderr.trim()
        this.failureError = new Error(
          `tavro-rust models-ccswitch-bridge exited (${code ?? signal ?? 'unknown'})${detail ? `: ${detail}` : ''}`
        )
      }
    })
    child.unref()
    this.originValue = `http://127.0.0.1:${port}`
    return this.originValue
  }

  registerRoute(route: RustBridgeRoute): void {
    const child = this.child
    if (!child || !child.stdin.writable) {
      throw new Error(
        'tavro-rust models-ccswitch-bridge is not running; native forwarding requires the Rust bridge.'
      )
    }
    try {
      child.stdin.write(`${JSON.stringify({ type: 'register', route })}\n`)
    } catch (error) {
      throw new Error(
        `Failed to register model route with tavro-rust models-ccswitch-bridge: ${error instanceof Error ? error.message : String(error)}`
      )
    }
  }

  async close(): Promise<void> {
    const child = this.child
    this.child = undefined
    this.originValue = undefined
    if (!child) {
      return
    }
    const exited = new Promise<void>((resolve) => {
      if (child.exitCode !== null || child.signalCode !== null) {
        resolve()
        return
      }
      child.once('exit', () => resolve())
    })
    try {
      if (child.stdin.writable) {
        child.stdin.write('{"type":"close"}\n')
      }
      child.stdin.end()
    } catch {
      // Channel already closed.
    }
    const graceful = await Promise.race([
      exited.then(() => true),
      new Promise<boolean>((resolve) => setTimeout(() => resolve(false), CLOSE_TIMEOUT_MS))
    ])
    if (!graceful && child.exitCode === null) {
      try {
        child.kill('SIGKILL')
      } catch {
        // Process already exited.
      }
      await Promise.race([exited, new Promise<void>((resolve) => setTimeout(resolve, 500))])
    }
  }
}

function parseReadyPort(line: string): number | undefined {
  try {
    const parsed: unknown = JSON.parse(line)
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      'type' in parsed &&
      parsed.type === 'ready' &&
      'port' in parsed &&
      typeof parsed.port === 'number' &&
      Number.isInteger(parsed.port) &&
      parsed.port > 0 &&
      parsed.port <= 65535
    ) {
      return parsed.port
    }
  } catch {
    return undefined
  }
  return undefined
}
