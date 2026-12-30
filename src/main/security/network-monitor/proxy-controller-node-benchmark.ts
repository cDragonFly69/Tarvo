import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import {
  assertLoopbackControllerUrl,
  BUILTIN_PROXY_NAMES,
  controllerRequest,
  isAutoSwitchKind,
  isSelectableCandidate,
  normalizeGroupKind,
  parseLocalControllerConfig,
  resolveLeafNode,
  selectPrimaryGroup,
  type ControllerEndpoint,
  type RawProxyEntry
} from './proxy-controller-protocol'

export const PROXY_NODE_DELAY_TIMEOUT_MS = 2_500
const CONTROLLER_FETCH_TIMEOUT_MS = 1_200
const COMMON_PORTS = [9090, 9097, 9095, 9091, 9999, 10810] as const
const CONFIG_RELATIVE_PATHS = [
  'Library/Application Support/com.follow.clash/config.yaml',
  'Library/Application Support/io.github.clash-verge-rev.clash-verge-rev/clash-verge.yaml',
  'Library/Application Support/io.github.clash-verge-rev.clash-verge-rev/config.yaml',
  '.config/flclash/config.yaml',
  '.config/clash/config.yaml',
  '.config/mihomo/config.yaml',
  '.config/clash-verge/clash-verge.yaml',
  '.config/sing-box/config.json'
] as const

const NODE_DELAY_TEST_URL = 'https://www.gstatic.com/generate_204'
const RESTRICTED_OR_INFO_NODE_PATTERN =
  /(?:^|[\s\-_|[\]()【】])(?:hk|cn|mo|ru|ir|kp|by|sy|cu|hong\s*kong|china|macau|russia|iran|belarus)(?:$|[\s\-_|[\]()【】\d])|香港|中国|回国|澳门|俄罗斯|伊朗|白俄|朝鲜|剩余流量|套餐到期|过期|官网|网址|客服|距离下次重置|流量重置|auto|自动选择|故障转移|负载均衡|直连|direct|reject/i

export type FastestSafeNodeResult = {
  groupName: string
  currentNode?: string
  currentLatencyMs: number | null
  bestNode: string
  bestLatencyMs: number
  testedCount: number
}

export function isSafeAiCandidateNodeName(name: string): boolean {
  const trimmed = name.trim()
  if (!trimmed || BUILTIN_PROXY_NAMES.has(trimmed.toUpperCase())) {
    return false
  }
  return !RESTRICTED_OR_INFO_NODE_PATTERN.test(trimmed)
}

async function discoverEndpoints(options?: {
  endpoints?: readonly { url: string; secret?: string }[]
  homeDir?: string
  env?: NodeJS.ProcessEnv
}): Promise<ControllerEndpoint[]> {
  const seen = new Set<string>()
  const list: ControllerEndpoint[] = []
  const add = (url: string, secret?: string): void => {
    try {
      const valid = assertLoopbackControllerUrl(url)
      const key = `${valid.origin}\0${secret ?? ''}`
      if (!seen.has(key)) {
        seen.add(key)
        list.push({ ...valid, ...(secret ? { secret } : {}) })
      }
    } catch {
      // Skip invalid candidate.
    }
  }
  if (options?.endpoints) {
    for (const ep of options.endpoints) {
      add(ep.url, ep.secret)
    }
    return list
  }
  const env = options?.env ?? process.env
  if (env.TAVRO_PROXY_CONTROLLER_URL?.trim()) {
    add(
      env.TAVRO_PROXY_CONTROLLER_URL.trim(),
      env.TAVRO_PROXY_CONTROLLER_SECRET?.trim() || undefined
    )
    if (env.TAVRO_PROXY_CONTROLLER_ONLY === '1') {
      return list
    }
  }
  const home = options?.homeDir ?? homedir()
  const configs = await Promise.all(
    CONFIG_RELATIVE_PATHS.map(async (rel) => {
      const full = path.join(home, rel)
      const text = await readFile(full, 'utf8').catch(() => null)
      return text ? parseLocalControllerConfig(full, text) : null
    })
  )
  for (const found of configs) {
    if (found) {
      add(found.url, found.secret)
    }
  }
  for (const port of COMMON_PORTS) {
    add(`http://127.0.0.1:${port}`)
  }
  return list
}

function isPlainRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val)
}

function parseRawProxyMap(raw: unknown): Record<string, RawProxyEntry> | null {
  if (!isPlainRecord(raw)) {
    return null
  }
  const map: Record<string, RawProxyEntry> = {}
  for (const [key, val] of Object.entries(raw)) {
    if (!isPlainRecord(val)) {
      continue
    }
    map[key] = {
      name: typeof val.name === 'string' ? val.name : undefined,
      type: typeof val.type === 'string' ? val.type : undefined,
      now: typeof val.now === 'string' ? val.now : undefined,
      all: Array.isArray(val.all)
        ? val.all.filter((item): item is string => typeof item === 'string')
        : undefined
    }
  }
  return map
}

async function fetchProxies(
  endpoint: ControllerEndpoint
): Promise<Record<string, RawProxyEntry> | null> {
  try {
    const res = await controllerRequest(endpoint, 'GET', '/proxies', CONTROLLER_FETCH_TIMEOUT_MS)
    if (res.statusCode !== 200) {
      return null
    }
    const parsed: unknown = JSON.parse(res.text)
    return isPlainRecord(parsed) ? parseRawProxyMap(parsed.proxies) : null
  } catch {
    return null
  }
}

async function measureNodeDelay(
  endpoint: ControllerEndpoint,
  nodeName: string,
  timeoutMs: number
): Promise<number | null> {
  try {
    const query = new URLSearchParams({ timeout: String(timeoutMs), url: NODE_DELAY_TEST_URL })
    const res = await controllerRequest(
      endpoint,
      'GET',
      `/proxies/${encodeURIComponent(nodeName)}/delay?${query.toString()}`,
      timeoutMs + 600
    )
    if (res.statusCode < 200 || res.statusCode >= 300) {
      return null
    }
    const parsed: unknown = JSON.parse(res.text)
    const delay = isPlainRecord(parsed) ? parsed.delay : undefined
    return typeof delay === 'number' && Number.isFinite(delay) && delay > 0 && delay < 5_000
      ? Math.round(delay)
      : null
  } catch {
    return null
  }
}

export async function findFastestSafeProxyNode(options?: {
  endpoints?: readonly { url: string; secret?: string }[]
  groupName?: string
  excludeCurrent?: boolean
  maxCandidates?: number
  delayTimeoutMs?: number
}): Promise<FastestSafeNodeResult | null> {
  let activeEndpoint: ControllerEndpoint | null = null
  let proxies: Record<string, RawProxyEntry> | null = null
  for (const endpoint of await discoverEndpoints(options)) {
    const fetched = await fetchProxies(endpoint)
    if (fetched) {
      activeEndpoint = endpoint
      proxies = fetched
      break
    }
  }
  if (!activeEndpoint || !proxies) {
    return null
  }
  const primary = selectPrimaryGroup(proxies, options?.groupName)
  if (!primary) {
    return null
  }
  const groupKind = normalizeGroupKind(primary.entry.type)
  const currentNode = resolveLeafNode(
    isAutoSwitchKind(groupKind) ? primary.name : primary.entry.now,
    proxies
  ).currentNode
  const allOptions = primary.entry.all ?? []
  const concrete = allOptions.filter((name) => isSelectableCandidate(name, proxies))
  const candidates = (concrete.length > 0 ? concrete : allOptions).filter((name) =>
    isSafeAiCandidateNodeName(name)
  )

  const maxCandidates = Math.max(1, Math.min(20, options?.maxCandidates ?? 12))
  const delayTimeoutMs = Math.max(
    500,
    Math.min(4_000, options?.delayTimeoutMs ?? PROXY_NODE_DELAY_TIMEOUT_MS)
  )
  const ordered: string[] = []
  if (currentNode && !options?.excludeCurrent && candidates.includes(currentNode)) {
    ordered.push(currentNode)
  }
  for (const name of candidates) {
    if (ordered.length >= maxCandidates) {
      break
    }
    if ((options?.excludeCurrent && name === currentNode) || ordered.includes(name)) {
      continue
    }
    ordered.push(name)
  }
  if (ordered.length === 0) {
    return null
  }

  let currentLatencyMs: number | null =
    currentNode && options?.excludeCurrent
      ? await measureNodeDelay(activeEndpoint, currentNode, delayTimeoutMs)
      : null

  const results: { node: string; delay: number }[] = []
  for (let i = 0; i < ordered.length; i += 4) {
    const measured = await Promise.all(
      ordered.slice(i, i + 4).map(async (node) => ({
        node,
        delay: await measureNodeDelay(activeEndpoint!, node, delayTimeoutMs)
      }))
    )
    for (const item of measured) {
      if (item.node === currentNode && item.delay !== null) {
        currentLatencyMs = item.delay
      }
      if (item.delay !== null) {
        results.push({ node: item.node, delay: item.delay })
      }
    }
  }
  if (results.length === 0) {
    return null
  }
  results.sort((a, b) => a.delay - b.delay)
  const best = results[0]!
  return {
    groupName: primary.name,
    ...(currentNode ? { currentNode } : {}),
    currentLatencyMs,
    bestNode: best.node,
    bestLatencyMs: best.delay,
    testedCount: ordered.length
  }
}
