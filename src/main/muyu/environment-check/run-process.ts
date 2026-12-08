/** 复刻 Muyu `dr.runProcess`：不抛异常，始终带回 exit code 与 stdout/stderr。 */
import { runProcess as runHostedProcess } from '@tavro/process-host'

export type MuyuProcessResult = { code: number; stdout: string; stderr: string }

const MAX_CAPTURED_BYTES = 256 * 1024

export async function runProcess(input: {
  program: string
  args: string[]
  timeoutMs?: number
}): Promise<MuyuProcessResult> {
  try {
    const result = await runHostedProcess({
      ...input,
      timeoutMs: input.timeoutMs ?? 4_000,
      maxOutputBytes: MAX_CAPTURED_BYTES
    })
    return {
      code: result.timedOut ? 124 : (result.code ?? 1),
      stdout: result.stdout,
      stderr: result.stderr || (result.timedOut ? 'timed out' : '')
    }
  } catch (error) {
    return { code: 1, stdout: '', stderr: error instanceof Error ? error.message : String(error) }
  }
}
