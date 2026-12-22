import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { once } from 'node:events'

export async function stopShieldVm(child: ChildProcessWithoutNullStreams) {
  if (child.exitCode !== null || child.signalCode !== null || !child.pid) {
    return
  }
  const closed = once(child, 'close')
  const timer = setTimeout(() => child.kill('SIGKILL'), 3000)
  child.stdin.end()
  try {
    await closed
  } finally {
    clearTimeout(timer)
  }
}
