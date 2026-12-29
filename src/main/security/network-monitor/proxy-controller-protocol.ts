import { request as httpRequest } from 'node:http'
import type { ProxyControllerGroupKind } from '../../../shared/security/network-monitor-types'

export const ALLOWED_LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1'])
export const BUILTIN_PROXY_NAMES = new Set([
  'DIRECT',
  'REJECT',
  'REJECT-DROP',
  'PASS',
  'COMPATIBLE'
])
export const PRIORITY_GROUP_NAMES = [
  'Claude',
  'CLAUDE',
  'Anthropic',
  'AI',
  'OpenAI',
  'PROXY',
  'Proxy',
  '节点选择',
  '手动切换',
  '选择节点',
  '🚀 节点选择',
  '🔰 节点选择',
  'Global',
  'GLOBAL'
] as const

export type ControllerEndpoint = {
  origin: string
  host: '127.0.0.1' | '::1'
  port: number
  secret?: string
}

export type RawProxyEntry = {
  name?: string
  type?: string
  now?: string
  all?: string[]
}

export function assertLoopbackControllerUrl(rawUrl: string): ControllerEndpoint {
  const trimmed = rawUrl.trim()
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`
  let parsed: URL
  try {
    parsed = new URL(withScheme)
  } catch {
    throw new Error('Invalid proxy controller URL.')
  }
  if (parsed.protocol !== 'http:') {
    throw new Error('Proxy controller must use HTTP on a loopback address.')
  }
  const hostname = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase()
  if (
    !ALLOWED_LOOPBACK_HOSTS.has(hostname) ||
    !/^http:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?\/?$/i.test(withScheme)
  ) {
    throw new Error('Proxy controller must be a loopback address (127.0.0.1, ::1 or localhost).')
  }
  const port = Number(parsed.port || 80)
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('Invalid proxy controller port.')
  }
  return {
    origin: `http://${hostname === '::1' ? '[::1]' : '127.0.0.1'}:${port}`,
    host: hostname === '::1' ? '::1' : '127.0.0.1',
    port
  }
}

function normalizeControllerBindAddress(rawAddress: string): string | null {
  const trimmed = rawAddress.trim().replace(/^['"]|['"]$/g, '')
  if (!trimmed) {
    return null
  }
  if (trimmed.startsWith(':')) {
    return `http://127.0.0.1${trimmed}`
  }
  if (trimmed.startsWith('0.0.0.0:')) {
    return `http://127.0.0.1:${trimmed.slice('0.0.0.0:'.length)}`
  }
  return /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`
}

export function unquoteYamlValue(raw: string): string {
  const trimmed = raw.trim()
  if (trimmed.startsWith('"')) {
    const match = /^"((?:[^"\\]|\\.)*)"(?:\s*(?:#.*)?)?$/.exec(trimmed)
    return match ? match[1].trim() : trimmed
  }
  if (trimmed.startsWith("'")) {
    const match = /^'((?:[^']|'')*)'(?:\s*(?:#.*)?)?$/.exec(trimmed)
    return match ? match[1].replace(/''/g, "'").trim() : trimmed
  }
  return trimmed.replace(/\s+#.*$/, '').trim()
}

export function parseLocalControllerConfig(
  filePath: string,
  content: string
): { url: string; secret?: string } | null {
  if (filePath.endsWith('.json')) {
    try {
      const parsed = JSON.parse(content) as {
        experimental?: { clash_api?: { external_controller?: unknown; secret?: unknown } }
      }
      const rawController = parsed?.experimental?.clash_api?.external_controller
      if (typeof rawController !== 'string') {
        return null
      }
      const normalized = normalizeControllerBindAddress(rawController)
      if (!normalized) {
        return null
      }
      const secret =
        typeof parsed?.experimental?.clash_api?.secret === 'string' &&
        parsed.experimental.clash_api.secret.trim()
          ? parsed.experimental.clash_api.secret.trim()
          : undefined
      return { url: normalized, ...(secret ? { secret } : {}) }
    } catch {
      return null
    }
  }
  const controllerMatch = /^\s*external-controller\s*:\s*(.+)$/m.exec(content)
  if (!controllerMatch?.[1]) {
    return null
  }
  const normalized = normalizeControllerBindAddress(unquoteYamlValue(controllerMatch[1]))
  if (!normalized) {
    return null
  }
  const secretMatch = /^\s*secret\s*:\s*(.+)$/m.exec(content)
  const secret = secretMatch?.[1] ? unquoteYamlValue(secretMatch[1]) : undefined
  return { url: normalized, ...(secret ? { secret } : {}) }
}

export function normalizeGroupKind(type: string | undefined): ProxyControllerGroupKind {
  const lower = (type ?? '').trim().toLowerCase()
  if (lower === 'selector' || lower === 'select') {
    return 'selector'
  }
  if (lower === 'urltest' || lower === 'url-test') {
    return 'url-test'
  }
  if (lower === 'fallback') {
    return 'fallback'
  }
  if (lower === 'loadbalance' || lower === 'load-balance') {
    return 'load-balance'
  }
  return 'other'
}

export function isAutoSwitchKind(kind: ProxyControllerGroupKind): boolean {
  return kind === 'url-test' || kind === 'fallback' || kind === 'load-balance'
}

export function isGroupEntry(entry: RawProxyEntry | undefined): boolean {
  return Boolean(entry && Array.isArray(entry.all) && entry.all.length > 0)
}

export function isSelectableCandidate(
  name: string,
  proxies: Record<string, RawProxyEntry>
): boolean {
  if (!name || BUILTIN_PROXY_NAMES.has(name.toUpperCase())) {
    return false
  }
  const entry = proxies[name]
  if (!entry) {
    return true
  }
  const kind = normalizeGroupKind(entry.type)
  return !isAutoSwitchKind(kind) && kind !== 'selector'
}

export function resolveLeafNode(
  startName: string | undefined,
  proxies: Record<string, RawProxyEntry>
): { currentNode?: string; autoGroupName?: string; autoGroupKind?: ProxyControllerGroupKind } {
  let cursor = startName
  let autoGroupName: string | undefined
  let autoGroupKind: ProxyControllerGroupKind | undefined
  const visited = new Set<string>()
  for (let depth = 0; depth < 6 && cursor; depth += 1) {
    if (visited.has(cursor)) {
      break
    }
    visited.add(cursor)
    const entry = proxies[cursor]
    if (!entry) {
      return { currentNode: cursor, autoGroupName, autoGroupKind }
    }
    const kind = normalizeGroupKind(entry.type)
    if (isAutoSwitchKind(kind) && !autoGroupName) {
      autoGroupName = cursor
      autoGroupKind = kind
    }
    if (!isGroupEntry(entry) || !entry.now) {
      return { currentNode: cursor, autoGroupName, autoGroupKind }
    }
    cursor = entry.now
  }
  return { currentNode: cursor, autoGroupName, autoGroupKind }
}

export function selectPrimaryGroup(
  proxies: Record<string, RawProxyEntry>,
  preferredGroupName?: string
): { name: string; entry: RawProxyEntry } | null {
  if (preferredGroupName) {
    const preferred = proxies[preferredGroupName]
    if (isGroupEntry(preferred)) {
      return { name: preferredGroupName, entry: preferred }
    }
  }
  for (const name of PRIORITY_GROUP_NAMES) {
    const entry = proxies[name]
    if (isGroupEntry(entry)) {
      return { name, entry }
    }
  }
  let firstAuto: { name: string; entry: RawProxyEntry } | null = null
  for (const [name, entry] of Object.entries(proxies)) {
    if (!isGroupEntry(entry)) {
      continue
    }
    const kind = normalizeGroupKind(entry.type)
    const hasRealNode = (entry.all ?? []).some(
      (item) => !BUILTIN_PROXY_NAMES.has(item.toUpperCase())
    )
    if (!hasRealNode) {
      continue
    }
    if (kind === 'selector') {
      return { name, entry }
    }
    if (isAutoSwitchKind(kind) && !firstAuto) {
      firstAuto = { name, entry }
    }
  }
  return firstAuto
}

export function controllerRequest(
  endpoint: ControllerEndpoint,
  method: 'GET' | 'PUT',
  requestPath: string,
  timeoutMs: number,
  body?: unknown
): Promise<{ statusCode: number; text: string }> {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : JSON.stringify(body)
    const headers: Record<string, string> = { accept: 'application/json' }
    if (endpoint.secret) {
      if (requestPath.startsWith('/v1/')) {
        headers['x-key'] = endpoint.secret
      } else {
        headers.authorization = `Bearer ${endpoint.secret}`
      }
    }
    if (payload !== null) {
      headers['content-type'] = 'application/json'
      headers['content-length'] = String(Buffer.byteLength(payload))
    }
    const req = httpRequest(
      {
        hostname: endpoint.host,
        port: endpoint.port,
        path: requestPath,
        method,
        headers,
        agent: false,
        family: endpoint.host === '::1' ? 6 : 4
      },
      (res) => {
        const chunks: Buffer[] = []
        let total = 0
        res.on('data', (chunk: Buffer) => {
          total += chunk.length
          if (total <= 2 * 1024 * 1024) {
            chunks.push(chunk)
          }
        })
        res.on('end', () => {
          clearTimeout(timer)
          resolve({
            statusCode: res.statusCode ?? 0,
            text: Buffer.concat(chunks).toString('utf8')
          })
        })
        res.on('error', (error) => {
          clearTimeout(timer)
          reject(error)
        })
      }
    )
    const timer = setTimeout(() => {
      req.destroy(Object.assign(new Error('Proxy controller timeout.'), { code: 'ETIMEDOUT' }))
    }, timeoutMs)
    timer.unref?.()
    req.once('error', (error) => {
      clearTimeout(timer)
      reject(error)
    })
    req.end(payload ?? undefined)
  })
}
