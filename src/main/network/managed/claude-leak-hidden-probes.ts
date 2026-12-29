import { errnoCodeOrUnknown } from '../../../shared/errors/errno-code'
import { runProcess } from '@tavro/process-host'
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { ClaudeLeakHealthCheckItem } from '../../../shared/network/managed-network'

const CMD_TIMEOUT_MS = 3_000
const SHELL_CONFIG_FILES = ['.zprofile', '.zshrc', '.bash_profile', '.bashrc'] as const
const PROXY_ENV_KEYS = new Set([
  'HTTP_PROXY',
  'HTTPS_PROXY',
  'ALL_PROXY',
  'http_proxy',
  'https_proxy',
  'all_proxy'
])
const CLOCK_SKEW_THRESHOLD_MS = 5 * 60 * 1000

function normalizeShellProxyValue(raw: string): string {
  const trimmed = raw.trim().replace(/^['"]|['"]$/g, '')
  if (!trimmed) {
    return ''
  }
  try {
    const parsed = new URL(trimmed)
    return `${parsed.protocol}//${parsed.hostname}:${parsed.port || (parsed.protocol === 'https:' ? 443 : 80)}`.toLowerCase()
  } catch {
    return trimmed.toLowerCase()
  }
}

export async function checkExternalClaudeApp(options?: {
  platform?: NodeJS.Platform
  probeRunning?: () => Promise<boolean>
}): Promise<ClaudeLeakHealthCheckItem> {
  const platform = options?.platform ?? process.platform
  if (platform !== 'darwin' && !options?.probeRunning) {
    return {
      id: 'external-claude',
      status: 'warn',
      summary: '请手动确认官方 Claude 客户端是否已退出'
    }
  }
  try {
    const running = options?.probeRunning
      ? await options.probeRunning()
      : await (async () => {
          const result = await runProcess({
            program: '/usr/bin/pgrep',
            args: ['-fl', 'Claude.app/Contents/MacOS/Claude'],
            timeoutMs: CMD_TIMEOUT_MS,
            maxOutputBytes: 64 * 1024,
            killOnOutputLimit: true
          })
          if (
            result.timedOut ||
            result.outputTruncated ||
            (result.code !== 0 && result.code !== 1)
          ) {
            throw new Error('进程检查失败')
          }
          if (result.code === 1 || !result.stdout.trim()) {
            return false
          }
          return result.stdout
            .split(/\r?\n/)
            .map((line) => line.trim())
            .filter(Boolean)
            .some((line) => !line.includes('Tavro.app') && !line.includes('tavro'))
        })()
    if (running) {
      return {
        id: 'external-claude',
        status: 'warn',
        summary: '检测到官方 Claude 客户端正在运行',
        detail:
          '检测到电脑上同时运行着官方 Claude 客户端，它可能不走 Tavro 代理而直接联网，建议先退出以免串环境'
      }
    }
    return {
      id: 'external-claude',
      status: 'ok',
      summary: '未发现官方 Claude 客户端并存'
    }
  } catch {
    return {
      id: 'external-claude',
      status: 'warn',
      summary: '无法检查官方 Claude 客户端，请手动确认是否已退出'
    }
  }
}

export async function checkShellProxyConfig(options?: {
  homeDir?: string
  activeProxyUrl?: string | null
  readFileText?: (filePath: string) => Promise<string | null>
}): Promise<ClaudeLeakHealthCheckItem> {
  const home = options?.homeDir ?? homedir()
  const activeNormalized = options?.activeProxyUrl
    ? normalizeShellProxyValue(options.activeProxyUrl)
    : ''
  const readText =
    options?.readFileText ??
    (async (filePath: string) => {
      try {
        return await readFile(filePath, 'utf8')
      } catch (error) {
        if (errnoCodeOrUnknown(error) !== 'ENOENT') {
          throw error
        }
        return null
      }
    })
  const findings: { file: string; vars: string[] }[] = []

  for (const filename of SHELL_CONFIG_FILES) {
    const content = await readText(join(home, filename)).catch(() => {
      findings.push({ file: `~/${filename}`, vars: ['无法读取'] })
      return null
    })
    if (!content) {
      continue
    }
    const vars = new Set<string>()
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim()
      if (!line || line.startsWith('#')) {
        continue
      }
      const match =
        /^(?:export\s+)?(HTTP_PROXY|HTTPS_PROXY|ALL_PROXY|http_proxy|https_proxy|all_proxy|TZ)\s*=\s*(.+)$/.exec(
          line
        )
      if (!match) {
        continue
      }
      const key = match[1]!
      const value = match[2]!.split(/\s+#/)[0]!.trim()
      if (!value || value.includes('${') || value.startsWith('$')) {
        continue
      }
      if (key === 'TZ') {
        vars.add('TZ')
        continue
      }
      if (PROXY_ENV_KEYS.has(key)) {
        const normalized = normalizeShellProxyValue(value)
        if (!activeNormalized || normalized !== activeNormalized) {
          vars.add(key)
        }
      }
    }
    if (vars.size > 0) {
      findings.push({ file: `~/${filename}`, vars: [...vars] })
    }
  }

  if (findings.length === 0) {
    return {
      id: 'shell-config',
      status: 'ok',
      summary: '终端配置文件未发现固定代理或时区冲突'
    }
  }
  const filesSummary = findings.map((f) => `${f.file}（${f.vars.join('、')}）`).join('；')
  return {
    id: 'shell-config',
    status: 'warn',
    summary: '请检查终端的代理或时区设置',
    detail: `请确认 ${filesSummary} 中的设置是否与当前节点一致。Tavro 不会修改这些文件。`
  }
}

export async function checkSystemClockSkew(options?: {
  serverTimeMs?: number | null
  probeServerTime?: () => Promise<number | null>
  now?: () => number
}): Promise<ClaudeLeakHealthCheckItem> {
  const nowMs = (options?.now ?? Date.now)()
  let serverTimeMs = options?.serverTimeMs ?? null
  if (serverTimeMs === null && options?.probeServerTime) {
    serverTimeMs = await options.probeServerTime().catch(() => null)
  }
  if (typeof serverTimeMs !== 'number' || !Number.isFinite(serverTimeMs)) {
    return {
      id: 'clock-skew',
      status: 'ok',
      summary: '待代理连通后自动核对系统时间'
    }
  }
  const diffMs = Math.abs(nowMs - serverTimeMs)
  if (diffMs > CLOCK_SKEW_THRESHOLD_MS) {
    const diffMinutes = Math.round(diffMs / 60_000)
    return {
      id: 'clock-skew',
      status: 'warn',
      summary: `本机时间与标准时间偏差约 ${diffMinutes} 分钟`,
      detail: '本机时间与标准时间偏差超过 5 分钟，可能导致登录认证异常，建议开启系统自动校时'
    }
  }
  return {
    id: 'clock-skew',
    status: 'ok',
    summary: '本机系统时间与标准时间一致'
  }
}
