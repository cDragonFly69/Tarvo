import { runProcess } from '@tavro/process-host'
import type { ProcessSpec } from '@tavro/process-host/process-spec'

/** runProcess resolves on nonzero exits; callers here treat a failed or truncated run as an error. */
export async function readCheckedProcessStdout(spec: ProcessSpec): Promise<string> {
  const result = await runProcess(spec)
  if (result.timedOut) {
    throw new Error(`${spec.program} timed out`)
  }
  if (result.code !== 0) {
    throw new Error(
      `${spec.program} failed (${result.signal ?? result.code}): ${result.stderr.trim()}`
    )
  }
  if (result.outputTruncated) {
    throw new Error(`${spec.program} output exceeded its limit`)
  }
  return result.stdout
}
