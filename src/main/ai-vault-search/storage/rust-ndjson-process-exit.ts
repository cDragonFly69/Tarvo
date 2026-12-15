import type { ChildProcessByStdio } from 'node:child_process'
import type { Readable, Writable } from 'node:stream'

export type PipedChild = ChildProcessByStdio<Writable, Readable, Readable>

export function killNdjsonChild(proc: PipedChild): void {
  if (proc.exitCode !== null || proc.killed) {
    return
  }
  try {
    proc.kill('SIGKILL')
  } catch {
    // Process may have exited between the check and kill.
  }
}

export function waitForNdjsonChildExit(proc: PipedChild, timeoutMs: number): Promise<boolean> {
  if (proc.exitCode !== null || proc.signalCode !== null) {
    return Promise.resolve(true)
  }
  return new Promise((resolve) => {
    let settled = false
    const finish = (exited: boolean): void => {
      if (settled) {
        return
      }
      settled = true
      clearTimeout(timer)
      proc.removeListener('close', onClose)
      resolve(exited)
    }
    const onClose = (): void => finish(true)
    const timer = setTimeout(() => finish(false), timeoutMs)
    const unref = (timer as { unref?: () => void }).unref
    if (typeof unref === 'function') {
      unref.call(timer)
    }
    proc.once('close', onClose)
  })
}
