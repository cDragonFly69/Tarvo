import { execFile } from 'node:child_process'
import { access } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { extractMacAppIconDataUrl } from './mac-app-icon-extract'

const execFileAsync = promisify(execFile)

export const SAFE_PNG_DATA_URL_PREFIX = 'data:image/png;base64,'
export const MAX_PNG_DATA_URL_LENGTH = 200_000
const STRICT_BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/
const DEFAULT_CACHE_TTL_MS = 30_000
const DEFAULT_COMMAND_TIMEOUT_MS = 1_500
const MAX_PARENT_CHAIN_DEPTH = 6

const ALLOWED_PROXY_PROTOCOLS = new Set([
  'http:',
  'https:',
  'socks:',
  'socks4:',
  'socks5:',
  'socks5h:'
])
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1'])

const FALLBACK_MAC_APP_BUNDLES: readonly { pattern: RegExp; bundles: readonly string[] }[] = [
  { pattern: /flclash/i, bundles: ['FlClash.app'] },
  {
    pattern: /clash[-_ ]?verge|verge[-_ ]?mihomo/i,
    bundles: ['Clash Verge.app', 'Clash Verge Rev.app']
  },
  { pattern: /clashx/i, bundles: ['ClashX Pro.app', 'ClashX Meta.app', 'ClashX.app'] },
  {
    pattern: /clash[-_ ]?meta|mihomo|\bclash\b/i,
    bundles: ['FlClash.app', 'Clash Verge.app', 'ClashX Pro.app', 'ClashX.app', 'Mihomo Party.app']
  },
  { pattern: /shadowrocket/i, bundles: ['Shadowrocket.app'] },
  { pattern: /surge/i, bundles: ['Surge.app'] },
  { pattern: /v2ray/i, bundles: ['v2rayN.app', 'V2rayU.app', 'V2RayXS.app'] },
  { pattern: /sing[-_ ]?box/i, bundles: ['SFM.app', 'Sing-box.app', 'sing-box.app'] },
  { pattern: /stash/i, bundles: ['Stash.app'] },
  { pattern: /loon/i, bundles: ['Loon.app'] },
  { pattern: /quantumult/i, bundles: ['Quantumult X.app'] }
]

export type DetectedProxyAppInfo = {
  proxyAppName?: string
  proxyAppIconDataUrl?: string
}

export type LsofListenEntry = { pid: number; command?: string }
export type PsProcessEntry = { ppid: number; comm: string }

export type ProxyAppDetectorDeps = {
  platform?: NodeJS.Platform
  homeDir?: string
  cacheTtlMs?: number
  now?: () => number
  runLsof?: (port: number) => Promise<string>
  runPs?: (pid: number) => Promise<string>
  pathExists?: (targetPath: string) => Promise<boolean>
  getFileIconDataUrl?: (appBundlePath: string) => Promise<string | undefined>
}

export function sanitizeProxyAppIconDataUrl(value: unknown): string | undefined {
  const trimmed = typeof value === 'string' ? value.trim() : ''
  if (
    !trimmed.startsWith(SAFE_PNG_DATA_URL_PREFIX) ||
    trimmed.length <= SAFE_PNG_DATA_URL_PREFIX.length ||
    trimmed.length > MAX_PNG_DATA_URL_LENGTH
  ) {
    return undefined
  }
  const payload = trimmed.slice(SAFE_PNG_DATA_URL_PREFIX.length)
  return STRICT_BASE64_PATTERN.test(payload) ? trimmed : undefined
}

export function parseLoopbackProxyPort(proxyUrl: string | null | undefined): number | null {
  const trimmed = typeof proxyUrl === 'string' ? proxyUrl.trim() : ''
  if (!trimmed) {
    return null
  }
  try {
    const parsed = new URL(trimmed)
    const host = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase()
    const port = Number(parsed.port)
    if (
      !ALLOWED_PROXY_PROTOCOLS.has(parsed.protocol.toLowerCase()) ||
      !LOOPBACK_HOSTS.has(host) ||
      !parsed.port ||
      !Number.isInteger(port) ||
      port < 1 ||
      port > 65535
    ) {
      return null
    }
    return port
  } catch {
    return null
  }
}

export function extractMacAppBundlePath(executablePath: string): string | null {
  const trimmed = executablePath.trim()
  return trimmed.startsWith('/') ? (/^(\/.+?\.app)(?:\/|$)/i.exec(trimmed)?.[1] ?? null) : null
}

const SELF_APP_NAME_PATTERN = /^(?:tavro|electron)(?:[\s._-]*helper(?:\s*\([^)]*\))?)?$/i

function isSelfProxyAppName(name: string | undefined): boolean {
  const trimmed = name?.trim()
  return Boolean(trimmed && SELF_APP_NAME_PATTERN.test(trimmed))
}

function isSelfProxyAppBundle(bundlePath: string): boolean {
  return isSelfProxyAppName(extractAppNameFromBundlePath(bundlePath))
}

export function extractAppNameFromBundlePath(bundlePath: string): string | undefined {
  return (
    path.posix
      .basename(bundlePath.trim())
      .replace(/\.app$/i, '')
      .trim() || undefined
  )
}

export function parseLsofListenEntries(stdout: string): LsofListenEntry[] {
  const entries: LsofListenEntry[] = []
  const seenPids = new Set<number>()
  let current: LsofListenEntry | null = null
  for (const rawLine of stdout.split(/\r?\n/)) {
    const tag = rawLine[0]
    const value = rawLine.slice(1).trim()
    if (tag === 'p') {
      const pid = Number.parseInt(value, 10)
      current = Number.isInteger(pid) && pid > 0 && !seenPids.has(pid) ? { pid } : null
      if (current) {
        seenPids.add(pid)
        entries.push(current)
      }
    } else if (tag === 'c' && current && value) {
      current.command = value
    }
  }
  return entries
}

export function parsePsParentEntry(stdout: string): PsProcessEntry | null {
  for (const rawLine of stdout.split(/\r?\n/)) {
    const match = /^(\d+)\s+(.+)$/.exec(rawLine.trim())
    const ppid = match ? Number.parseInt(match[1], 10) : -1
    const comm = match ? match[2].trim() : ''
    if (ppid >= 0 && comm) {
      return { ppid, comm }
    }
  }
  return null
}

const defaultRunLsof = async (port: number): Promise<string> =>
  (
    await execFileAsync('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-F', 'pcn'], {
      timeout: DEFAULT_COMMAND_TIMEOUT_MS
    })
  ).stdout

const defaultRunPs = async (pid: number): Promise<string> =>
  (
    await execFileAsync('ps', ['-p', String(pid), '-o', 'ppid=,comm='], {
      timeout: DEFAULT_COMMAND_TIMEOUT_MS
    })
  ).stdout

const defaultPathExists = async (targetPath: string): Promise<boolean> =>
  access(targetPath)
    .then(() => true)
    .catch(() => false)

export class NetworkProxyAppDetector {
  private readonly deps: Required<ProxyAppDetectorDeps>
  private readonly cache = new Map<string, { info: DetectedProxyAppInfo; checkedAt: number }>()

  constructor(deps: ProxyAppDetectorDeps = {}) {
    this.deps = {
      platform: deps.platform ?? process.platform,
      homeDir: deps.homeDir ?? homedir(),
      cacheTtlMs: deps.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS,
      now: deps.now ?? (() => Date.now()),
      runLsof: deps.runLsof ?? defaultRunLsof,
      runPs: deps.runPs ?? defaultRunPs,
      pathExists: deps.pathExists ?? defaultPathExists,
      getFileIconDataUrl: deps.getFileIconDataUrl ?? extractMacAppIconDataUrl
    }
  }

  clearCache(): void {
    this.cache.clear()
  }

  async detect(
    proxyUrl: string | null | undefined,
    options?: { forceRefresh?: boolean }
  ): Promise<DetectedProxyAppInfo> {
    const port = this.deps.platform === 'darwin' ? parseLoopbackProxyPort(proxyUrl) : null
    if (port === null || !proxyUrl) {
      return {}
    }

    const cacheKey = proxyUrl.trim().toLowerCase()
    const now = this.deps.now()
    const cached = options?.forceRefresh ? undefined : this.cache.get(cacheKey)
    if (cached && now - cached.checkedAt < this.deps.cacheTtlMs) {
      return cached.info
    }

    const info = await this.probeMacProxyApp(port)
    this.cache.set(cacheKey, { info, checkedAt: now })
    return info
  }

  private async probeMacProxyApp(port: number): Promise<DetectedProxyAppInfo> {
    const entries = parseLsofListenEntries(await this.deps.runLsof(port).catch(() => ''))
    if (entries.length === 0) {
      return {}
    }

    const fallbackHints: string[] = []
    for (const entry of entries) {
      const entryHints: string[] = []
      if (entry.command) {
        entryHints.push(entry.command)
      }
      const bundlePath = await this.findBundlePathInProcessChain(entry.pid, entryHints)
      if (bundlePath) {
        if (isSelfProxyAppBundle(bundlePath)) {
          continue
        }
        return this.buildDetectedInfo(bundlePath, entry.command)
      }
      if (entryHints.some((hint) => isSelfProxyAppName(hint))) {
        continue
      }
      fallbackHints.push(...entryHints)
    }

    const fallbackBundle = await this.findFallbackAppBundle(fallbackHints)
    if (fallbackBundle) {
      return this.buildDetectedInfo(fallbackBundle, fallbackHints[0])
    }

    const fallbackName = fallbackHints[0]?.trim()
    return fallbackName ? { proxyAppName: fallbackName } : {}
  }

  private async findBundlePathInProcessChain(
    startPid: number,
    fallbackHints: string[]
  ): Promise<string | null> {
    const visited = new Set<number>()
    let currentPid = startPid
    for (let depth = 0; depth < MAX_PARENT_CHAIN_DEPTH; depth += 1) {
      if (!Number.isInteger(currentPid) || currentPid <= 1 || visited.has(currentPid)) {
        break
      }
      visited.add(currentPid)
      const parsed = parsePsParentEntry(await this.deps.runPs(currentPid).catch(() => ''))
      if (!parsed) {
        break
      }
      const bundlePath = extractMacAppBundlePath(parsed.comm)
      if (bundlePath) {
        return bundlePath
      }
      const basename = path.posix.basename(parsed.comm).trim()
      if (basename) {
        fallbackHints.push(basename)
      }
      currentPid = parsed.ppid
    }
    return null
  }

  private async findFallbackAppBundle(hints: readonly string[]): Promise<string | null> {
    const roots = ['/Applications', path.posix.join(this.deps.homeDir, 'Applications')]
    for (const hint of hints) {
      for (const rule of FALLBACK_MAC_APP_BUNDLES) {
        if (!rule.pattern.test(hint)) {
          continue
        }
        for (const bundleName of rule.bundles) {
          for (const root of roots) {
            const candidate = path.posix.join(root, bundleName)
            if (await this.deps.pathExists(candidate)) {
              return candidate
            }
          }
        }
      }
    }
    return null
  }

  private async buildDetectedInfo(
    appBundlePath: string,
    fallbackCommand?: string
  ): Promise<DetectedProxyAppInfo> {
    const proxyAppName = extractAppNameFromBundlePath(appBundlePath) ?? fallbackCommand?.trim()
    const proxyAppIconDataUrl = sanitizeProxyAppIconDataUrl(
      await this.deps.getFileIconDataUrl(appBundlePath).catch(() => undefined)
    )
    return {
      ...(proxyAppName ? { proxyAppName } : {}),
      ...(proxyAppIconDataUrl ? { proxyAppIconDataUrl } : {})
    }
  }
}

const defaultProxyAppDetector = new NetworkProxyAppDetector()

export function detectLocalProxyApp(
  proxyUrl: string | null | undefined,
  options?: { forceRefresh?: boolean }
): Promise<DetectedProxyAppInfo> {
  return defaultProxyAppDetector.detect(proxyUrl, options)
}
