/** Muyu ahn()：外部官方 Claude 桌面客户端是否在运行（它的后台流量不受代理保护）。 */
import { runProcess } from './run-process'

const PREFLIGHT_TIMEOUT_MS = 2_500

/** 外部官方 Claude 桌面客户端是否在运行（它的后台流量不受代理保护）。 */
export async function detectExternalClaudeDesktop(): Promise<boolean> {
  try {
    if (process.platform === 'win32') {
      const result = await runProcess({
        program: 'tasklist.exe',
        args: ['/fo', 'csv', '/nh'],
        timeoutMs: PREFLIGHT_TIMEOUT_MS
      })
      if (result.code !== 0) {
        return false
      }
      return result.stdout.split(/\r?\n/).some((line) => /,"?claude(?:\.exe)?"?,/i.test(line))
    }
    if (process.platform === 'darwin') {
      const result = await runProcess({
        program: '/usr/bin/pgrep',
        args: ['-f', '/Claude.app/Contents/MacOS/Claude'],
        timeoutMs: PREFLIGHT_TIMEOUT_MS
      }).catch(() => null)
      return Boolean(result && result.code === 0 && result.stdout.trim().length > 0)
    }
    const result = await runProcess({
      program: 'pgrep',
      args: ['-x', 'claude-desktop'],
      timeoutMs: PREFLIGHT_TIMEOUT_MS
    }).catch(() => null)
    return Boolean(result && result.code === 0 && result.stdout.trim().length > 0)
  } catch {
    return false
  }
}
