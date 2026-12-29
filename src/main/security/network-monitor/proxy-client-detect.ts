import { windowsSystem32Binary } from '@tavro/process-host/windows-system-binary'
import { readCheckedProcessStdout } from '../../process-output/checked-process-stdout'
import type { LocalProxyCandidate } from '../shield/shield-auto-detect'

type ProxyClientRule = { name: string; pattern: RegExp }

const PROXY_CLIENTS: readonly ProxyClientRule[] = [
  { name: 'FlClash', pattern: /flclash/i },
  { name: 'Clash Verge', pattern: /clash[-_ ]?verge|clash-verge-rev/i },
  { name: 'Mihomo', pattern: /mihomo/i },
  { name: 'Clash', pattern: /\bclash\b/i },
  { name: 'Shadowrocket', pattern: /shadowrocket/i },
  { name: 'Surge', pattern: /surge/i },
  { name: 'Sing-box', pattern: /sing[-_ ]?box/i },
  { name: 'V2Ray', pattern: /v2ray|v2rayu|v2rayx/i }
]

export const DIRECT_CONNECTION_NAME = '系统直连'

export function identifyProxyClient(processNames: readonly string[]): string | null {
  for (const rule of PROXY_CLIENTS) {
    if (processNames.some((name) => rule.pattern.test(name))) {
      return rule.name
    }
  }
  return null
}

export function parseWindowsTasklistCsv(stdout: string): string[] {
  const names: string[] = []
  for (const rawLine of stdout.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line.startsWith('"')) {
      continue
    }
    const name = /^"([^"]+)"/.exec(line)?.[1]?.trim()
    if (name && !/^INFO:/i.test(name)) {
      names.push(name)
    }
  }
  return names
}

/** Platform-aware, failure-tolerant process listing; unavailable platforms degrade to an empty list. */
export async function listProxyClientProcessNames(
  platform: NodeJS.Platform = process.platform
): Promise<string[]> {
  if (platform === 'win32') {
    try {
      const stdout = await readCheckedProcessStdout({
        program: windowsSystem32Binary('tasklist.exe'),
        args: ['/FO', 'CSV', '/NH'],
        timeoutMs: 2000
      })
      return parseWindowsTasklistCsv(stdout)
    } catch {
      return []
    }
  }
  if (platform !== 'darwin' && platform !== 'linux') {
    return []
  }
  try {
    const stdout = await readCheckedProcessStdout({
      program: 'ps',
      args: ['-axo', 'comm='],
      timeoutMs: 1500
    })
    return stdout
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
  } catch {
    return []
  }
}

export function resolveProxyClientName(
  processNames: readonly string[],
  candidates: readonly LocalProxyCandidate[]
): string {
  const identified = identifyProxyClient(processNames)
  if (identified) {
    return identified
  }
  if (candidates.length === 0) {
    return DIRECT_CONNECTION_NAME
  }
  return candidates[0]?.source === 'scutil' ? '系统代理' : '本机代理'
}

export function buildLockedProxyCandidate(
  lockedUrl: string | undefined
): LocalProxyCandidate | null {
  const trimmed = lockedUrl?.trim()
  if (!trimmed) {
    return null
  }
  try {
    const parsed = new URL(trimmed)
    const protocol =
      parsed.protocol === 'https:'
        ? 'https'
        : parsed.protocol === 'socks5:' || parsed.protocol === 'socks5h:'
          ? 'socks5'
          : 'http'
    const port = Number(parsed.port || (protocol === 'https' ? 443 : 80))
    const host = parsed.hostname.replace(/^\[|\]$/g, '')
    return { host, port, protocol, source: 'env' }
  } catch {
    return null
  }
}

export function resolveProbeCandidates(
  candidates: readonly LocalProxyCandidate[],
  strictProxy: boolean,
  lockedUrl: string | undefined
): LocalProxyCandidate[] {
  if (!strictProxy) {
    return [...candidates]
  }
  const locked = buildLockedProxyCandidate(lockedUrl)
  return locked ? [locked] : [...candidates]
}

export function primaryProxyUrlForCandidates(
  candidates: readonly LocalProxyCandidate[]
): string | null {
  const sourceRank = (v: LocalProxyCandidate) =>
    v.source === 'scutil' ? 0 : v.source === 'env' ? 1 : 2
  const protoRank = (v: LocalProxyCandidate) =>
    v.protocol === 'http' ? 0 : v.protocol === 'https' ? 1 : 2
  const first = [...candidates].sort(
    (a, b) => sourceRank(a) - sourceRank(b) || protoRank(a) - protoRank(b)
  )[0]
  if (!first) {
    return null
  }
  const host = first.host.includes(':') ? `[${first.host}]` : first.host
  return `${first.protocol}://${host}:${first.port}`
}
