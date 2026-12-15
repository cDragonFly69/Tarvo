import type { ChildProcessByStdio } from 'node:child_process'
import type { Readable, Writable } from 'node:stream'

const MAX_STDERR_BYTES = 8 * 1024

type WorkspaceChild = ChildProcessByStdio<Writable, Readable, Readable>

export function observeRustWorkspaceChild(
  child: WorkspaceChild,
  command: { maxResponseBytes: number; onOversizeError: () => Error },
  isStopped: () => boolean,
  cancel: (error: Error) => void,
  fail: (error: unknown) => void
): {
  response: () => Buffer
  diagnostic: () => string
  onStdinError: (error: unknown) => void
} {
  const stdout: Buffer[] = []
  let bytes = 0
  const stderr: Buffer[] = []
  let remaining = MAX_STDERR_BYTES

  function onStdinError(error: unknown): void {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'EPIPE') {
      return
    }
    fail(error)
  }

  child.stdout.on('error', fail)
  child.stderr.on('error', fail)
  child.stdout.on('data', (chunk: Buffer) => {
    if (isStopped()) {
      return
    }
    bytes += chunk.length
    if (bytes > command.maxResponseBytes) {
      cancel(command.onOversizeError())
      return
    }
    stdout.push(chunk)
  })
  child.stderr.on('data', (chunk: Buffer) => {
    if (remaining > 0) {
      stderr.push(chunk.subarray(0, remaining))
      remaining -= chunk.length
    }
  })
  child.stdin.on('error', onStdinError)

  return {
    response: () => Buffer.concat(stdout, bytes),
    diagnostic: () => Buffer.concat(stderr).toString('utf8').trim(),
    onStdinError
  }
}

export function terminateRustWorkspaceChild(child: WorkspaceChild | null): void {
  if (!child) {
    return
  }
  try {
    child.stdin.destroy()
  } catch {
    /* ignore */
  }
  if (!child.killed && child.exitCode === null && child.signalCode === null) {
    try {
      child.kill('SIGKILL')
    } catch {
      /* ignore */
    }
  }
}
