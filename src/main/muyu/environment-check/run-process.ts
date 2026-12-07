/** 复刻 Muyu `dr.runProcess`：不抛异常，始终带回 exit code 与 stdout/stderr。 */
import { spawn } from 'node:child_process'

export type MuyuProcessResult = { code: number; stdout: string; stderr: string }

const MAX_CAPTURED_BYTES = 256 * 1024

export function runProcess(input: {
  program: string
  args: string[]
  timeoutMs?: number
}): Promise<MuyuProcessResult> {
  return new Promise((resolve) => {
    let stdout = ''
    let stderr = ''
    let settled = false
    let child: ReturnType<typeof spawn>
    try {
      child = spawn(input.program, input.args, { stdio: ['ignore', 'pipe', 'pipe'] })
    } catch (error) {
      resolve({
        code: 1,
        stdout: '',
        stderr: error instanceof Error ? error.message : String(error)
      })
      return
    }
    const timer = setTimeout(() => {
      finish(124, stderr || 'timed out')
      child.kill('SIGKILL')
    }, input.timeoutMs ?? 4_000)
    timer.unref?.()
    const finish = (code: number, extra?: string): void => {
      if (settled) {
        return
      }
      settled = true
      clearTimeout(timer)
      resolve({ code, stdout, stderr: extra ?? stderr })
    }
    child.stdout?.on('data', (chunk: Buffer) => {
      if (stdout.length < MAX_CAPTURED_BYTES) {
        stdout += chunk.toString('utf8')
      }
    })
    child.stderr?.on('data', (chunk: Buffer) => {
      if (stderr.length < MAX_CAPTURED_BYTES) {
        stderr += chunk.toString('utf8')
      }
    })
    child.once('error', (error) => finish(1, error.message))
    child.once('close', (code) => finish(code ?? 1))
  })
}
