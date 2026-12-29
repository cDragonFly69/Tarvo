import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { connect } from 'node:net'
import { promisify } from 'node:util'
import type {
  ShieldAutoConfigureResult,
  ShieldProxyNode,
  ShieldProxyProtocol
} from '../../../shared/security/shield-types'
import { getManagedNetworkIfConfigured } from '../../network/managed/network-desktop'
import { readManagedNetworkProxyFromDisk } from './shield-loopback-sync'
import { parseLoopbackProxyUrl, resolveManagedNetworkLoopbackProxy } from './shield-node-url'
import type { ShieldSettingsStore } from './shield-settings-store'
import { DEFAULT_ISOLATION_DEFAULT_VERSION } from './shield-settings-migration'

export { launchLocalVmApp, type LaunchVmAppDeps } from './vm/shield-vm-app-launch'

const execFileAsync = promisify(execFile)

const DEFAULT_PROBE_TIMEOUT_MS = 250

export const COMMON_LOCAL_PROXY_PORTS: readonly {
  port: number
  protocol: ShieldProxyProtocol
}[] = [
  { port: 7897, protocol: 'socks5' },
  { port: 7890, protocol: 'socks5' },
  { port: 7891, protocol: 'socks5' },
  { port: 6153, protocol: 'socks5' },
  { port: 6152, protocol: 'http' },
  { port: 10808, protocol: 'socks5' },
  { port: 10809, protocol: 'http' },
  { port: 1080, protocol: 'socks5' },
  { port: 1082, protocol: 'http' },
  { port: 2080, protocol: 'http' },
  { port: 8889, protocol: 'http' },
  { port: 1087, protocol: 'http' }
]

export type LocalProxyCandidate = {
  protocol: ShieldProxyProtocol
  host: string
  port: number
  source: 'managed-network' | 'scutil' | 'env' | 'port-scan'
}

export type AutoDetectDeps = {
  platform?: NodeJS.Platform
  env?: NodeJS.ProcessEnv
  managedNetworkProxyUrl?: string | null
  readScutilProxy?: () => Promise<string>
  probePort?: (host: string, port: number, timeoutMs: number) => Promise<boolean>
}

export function probeLocalPort(
  host: string,
  port: number,
  timeoutMs = DEFAULT_PROBE_TIMEOUT_MS
): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ host, port })
    let settled = false
    const finish = (reachable: boolean): void => {
      if (settled) {
        return
      }
      settled = true
      clearTimeout(timer)
      socket.destroy()
      resolve(reachable)
    }
    const timer = setTimeout(() => finish(false), Math.min(timeoutMs, DEFAULT_PROBE_TIMEOUT_MS))
    socket.once('connect', () => finish(true))
    socket.once('error', () => finish(false))
  })
}

async function defaultReadScutilProxy(): Promise<string> {
  const { stdout } = await execFileAsync('/usr/sbin/scutil', ['--proxy'], { timeout: 1500 })
  return stdout
}

export function parseScutilProxyOutput(output: string): LocalProxyCandidate[] {
  const fields = new Map<string, string>()
  for (const rawLine of output.split(/\r?\n/)) {
    const match = /^\s*([A-Za-z0-9_]+)\s*:\s*(.+?)\s*$/.exec(rawLine)
    if (match) {
      fields.set(match[1], match[2])
    }
  }

  const results: LocalProxyCandidate[] = []
  const pushIfEnabled = (
    enableKey: string,
    hostKey: string,
    portKey: string,
    protocol: ShieldProxyProtocol
  ): void => {
    if (fields.get(enableKey) !== '1') {
      return
    }
    const host = fields.get(hostKey)?.trim()
    const port = Number.parseInt(fields.get(portKey) ?? '', 10)
    if (host && Number.isInteger(port) && port >= 1 && port <= 65535) {
      results.push({ protocol, host, port, source: 'scutil' })
    }
  }

  pushIfEnabled('SOCKSEnable', 'SOCKSProxy', 'SOCKSPort', 'socks5')
  pushIfEnabled('HTTPEnable', 'HTTPProxy', 'HTTPPort', 'http')
  pushIfEnabled('HTTPSEnable', 'HTTPSProxy', 'HTTPSPort', 'http')
  return results
}

function mapUrlProtocol(protocol: string): ShieldProxyProtocol {
  if (
    protocol === 'socks:' ||
    protocol === 'socks4:' ||
    protocol === 'socks5:' ||
    protocol === 'socks5h:'
  ) {
    return 'socks5'
  }
  if (protocol === 'https:') {
    return 'https'
  }
  return 'http'
}

export function parseEnvProxyCandidates(env: NodeJS.ProcessEnv): LocalProxyCandidate[] {
  const keys = ['ALL_PROXY', 'all_proxy', 'HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy']
  const results: LocalProxyCandidate[] = []
  for (const key of keys) {
    const raw = env[key]?.trim()
    if (!raw) {
      continue
    }
    const normalized = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(raw) ? raw : `http://${raw}`
    try {
      const parsed = new URL(normalized)
      const host = parsed.hostname.replace(/^\[|\]$/g, '').trim()
      const port = Number.parseInt(parsed.port, 10)
      if (host && Number.isInteger(port) && port >= 1 && port <= 65535) {
        results.push({
          protocol: mapUrlProtocol(parsed.protocol),
          host,
          port,
          source: 'env'
        })
      }
    } catch {
      continue
    }
  }
  return results
}

function deduplicateCandidates(candidates: readonly LocalProxyCandidate[]): LocalProxyCandidate[] {
  const byEndpoint = new Map<string, LocalProxyCandidate>()
  const sourceRank: Record<LocalProxyCandidate['source'], number> = {
    'managed-network': 0,
    scutil: 1,
    env: 2,
    'port-scan': 3
  }
  const protocolRank: Record<ShieldProxyProtocol, number> = {
    socks5: 0,
    http: 1,
    https: 2
  }

  for (const candidate of candidates) {
    const normalizedHost =
      candidate.host.toLowerCase() === 'localhost' ? '127.0.0.1' : candidate.host
    const key = `${normalizedHost.toLowerCase()}:${candidate.port}`
    const existing = byEndpoint.get(key)
    if (!existing) {
      byEndpoint.set(key, { ...candidate, host: normalizedHost })
      continue
    }
    const candidateBetter =
      sourceRank[candidate.source] < sourceRank[existing.source] ||
      (sourceRank[candidate.source] === sourceRank[existing.source] &&
        protocolRank[candidate.protocol] < protocolRank[existing.protocol])
    if (candidateBetter) {
      byEndpoint.set(key, { ...candidate, host: normalizedHost })
    }
  }

  return Array.from(byEndpoint.values()).sort((a, b) => {
    const sourceDiff = sourceRank[a.source] - sourceRank[b.source]
    if (sourceDiff !== 0) {
      return sourceDiff
    }
    return protocolRank[a.protocol] - protocolRank[b.protocol]
  })
}

export async function detectLocalProxyCandidates(
  deps: AutoDetectDeps = {}
): Promise<LocalProxyCandidate[]> {
  const platform = deps.platform ?? process.platform
  const env = deps.env ?? process.env
  const readScutil = deps.readScutilProxy ?? defaultReadScutilProxy
  const probe = deps.probePort ?? probeLocalPort

  const scutilPromise =
    platform === 'darwin'
      ? readScutil()
          .then(parseScutilProxyOutput)
          .catch(() => [] as LocalProxyCandidate[])
      : Promise.resolve([] as LocalProxyCandidate[])

  const managedProxy =
    deps.managedNetworkProxyUrl !== undefined
      ? parseLoopbackProxyUrl(deps.managedNetworkProxyUrl)
      : resolveManagedNetworkLoopbackProxy(
          getManagedNetworkIfConfigured()?.settingsSnapshot().settings
        )
  const managedCandidates: LocalProxyCandidate[] = managedProxy
    ? [
        {
          protocol: managedProxy.protocol,
          host: managedProxy.host,
          port: managedProxy.port,
          source: 'managed-network'
        }
      ]
    : []

  const envCandidates = parseEnvProxyCandidates(env)
  const scutilCandidates = await scutilPromise

  const scanCandidates: LocalProxyCandidate[] = COMMON_LOCAL_PROXY_PORTS.map((entry) => ({
    protocol: entry.protocol,
    host: '127.0.0.1',
    port: entry.port,
    source: 'port-scan'
  }))

  const uniqueToProbe = deduplicateCandidates([
    ...managedCandidates,
    ...scutilCandidates,
    ...envCandidates,
    ...scanCandidates
  ])

  const reachableChecks = await Promise.all(
    uniqueToProbe.map(async (candidate) => ({
      candidate,
      reachable: await probe(candidate.host, candidate.port, DEFAULT_PROBE_TIMEOUT_MS).catch(
        () => false
      )
    }))
  )

  return reachableChecks.filter((entry) => entry.reachable).map((entry) => entry.candidate)
}

export async function autoConfigureShieldProxy(
  store: ShieldSettingsStore,
  params?: { agent?: string; accountKey?: string },
  deps: AutoDetectDeps = {}
): Promise<ShieldAutoConfigureResult> {
  const effectiveDeps: AutoDetectDeps =
    deps.managedNetworkProxyUrl === undefined && !getManagedNetworkIfConfigured()
      ? {
          ...deps,
          managedNetworkProxyUrl: await readManagedNetworkProxyFromDisk(store.getUserDataDir())
        }
      : deps
  const candidates = await detectLocalProxyCandidates(effectiveDeps)
  if (candidates.length === 0) {
    return {
      ok: false,
      snapshot: await store.getSnapshot(params),
      message: '未检测到运行中的本机代理软件，请先打开 Clash / Surge 等代理软件后再点重试'
    }
  }

  const best = candidates[0]
  const current = await store.load()
  const normalizedHost = best.host.toLowerCase()
  const existingNode = current.nodes.find(
    (node) => node.host.trim().toLowerCase() === normalizedHost && node.port === best.port
  )

  const targetNode: ShieldProxyNode = existingNode ?? {
    id: randomUUID(),
    name: `本机代理 (${best.host}:${best.port})`,
    protocol: best.protocol,
    host: best.host,
    port: best.port
  }

  if (!existingNode) {
    await store.upsertNode(targetNode)
  }

  if (!current.enabled || current.isolationTier === 'off') {
    await store.updateSettings({
      enabled: true,
      isolationTier: 'seatbelt-standard',
      isolationDefaultVersion: DEFAULT_ISOLATION_DEFAULT_VERSION
    })
  }

  if (params?.agent) {
    await store.bindAccount({
      agent: params.agent,
      accountKey: params.accountKey || 'default',
      nodeId: targetNode.id
    })
  }

  await store.probeHealth({
    agent: params?.agent,
    accountKey: params?.accountKey || (params?.agent ? 'default' : undefined),
    forceRefresh: true
  })

  return {
    ok: true,
    detectedNode: targetNode,
    snapshot: await store.getSnapshot(params),
    message: `已自动识别并配置本机代理 (${best.host}:${best.port})`
  }
}
