import type { ChildProcess } from 'node:child_process'
import { spawnProcess } from '@tavro/process-host'

export const RUST_WATCHER_SUBCOMMAND = 'workspace-file-watch'
const MAX_STDOUT_LINE_BYTES = 8 * 1024 * 1024

/** Spawn the Rust watcher and expose its NDJSON stdio through the child-process event surface. */
export function spawnRustWatcherChild(executable: string, canaryDir: string | null): ChildProcess {
  const child = spawnProcess({
    program: executable,
    args: [RUST_WATCHER_SUBCOMMAND],
    env: {
      ...process.env,
      ...(canaryDir ? { TAVRO_WATCHER_CANARY_DIR: canaryDir } : {})
    },
    stdio: ['pipe', 'pipe', 'pipe']
  })
  const stdin = child.stdin
  const stdout = child.stdout
  let connected = true
  let processExited = false
  let disconnectEmitted = false

  const emitDisconnect = (): void => {
    if (disconnectEmitted || processExited) {
      return
    }
    disconnectEmitted = true
    connected = false
    child.emit('disconnect')
  }

  stdin.on('error', () => {
    connected = false
  })
  stdout.on('error', emitDisconnect)
  child.stderr.on('error', () => undefined)

  let buffer = ''
  stdout.setEncoding('utf8')
  stdout.on('data', (chunk: string) => {
    buffer += chunk
    if (Buffer.byteLength(buffer, 'utf8') > MAX_STDOUT_LINE_BYTES) {
      console.error('[parcel-watcher-process] Rust watcher stdout exceeded 8 MiB line limit')
      connected = false
      try {
        child.kill('SIGKILL')
      } catch {
        // The exit handler owns recovery.
      }
      return
    }
    let newlineIndex = buffer.indexOf('\n')
    while (newlineIndex !== -1) {
      const line = buffer.slice(0, newlineIndex).trim()
      buffer = buffer.slice(newlineIndex + 1)
      if (line.length > 0) {
        try {
          child.emit('message', JSON.parse(line))
        } catch (error) {
          console.error('[parcel-watcher-process] invalid Rust watcher message:', error)
        }
      }
      newlineIndex = buffer.indexOf('\n')
    }
  })
  stdout.on('close', emitDisconnect)

  child.on('exit', () => {
    processExited = true
    connected = false
  })
  child.on('close', () => {
    processExited = true
    connected = false
  })

  const send = (message: unknown, callback?: (error: Error | null) => void): boolean => {
    if (!connected || processExited || stdin.destroyed || stdin.writableEnded) {
      return false
    }
    try {
      const accepted = stdin.write(`${JSON.stringify(message)}\n`, 'utf8')
      callback?.(null)
      return accepted
    } catch (error) {
      callback?.(error instanceof Error ? error : new Error(String(error)))
      return false
    }
  }

  const kill = (signal?: NodeJS.Signals | number): boolean => {
    connected = false
    try {
      stdin.end()
    } catch {
      // Stream already closed; the signal below still terminates the child.
    }
    try {
      return child.kill(signal as NodeJS.Signals | undefined)
    } catch {
      return false
    }
  }

  return new Proxy(child, {
    get(target, property) {
      if (property === 'connected') {
        return connected && !processExited && target.exitCode === null && !target.killed
      }
      if (property === 'send') {
        return send
      }
      if (property === 'kill') {
        return kill
      }
      const value: unknown = Reflect.get(target, property, target)
      return typeof value === 'function'
        ? // oxlint-disable-next-line typescript/no-unsafe-function-type -- SAFETY: Node ChildProcess methods are invoked with their original receiver.
          (value as (...args: unknown[]) => unknown).bind(target)
        : value
    }
  })
}
