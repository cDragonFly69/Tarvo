import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { managedNetworkStateSchema } from '../../../shared/network/managed-network'
import type { ManagedNetworkSettings } from '../../../shared/network/managed-network'
import type {
  ShieldProxyNode,
  ShieldSettings,
  ShieldSnapshot
} from '../../../shared/security/shield-types'
import { invalidateSystemDnsCache } from '../../network/managed/claude-leak-health'
import { loopbackHost, normalizeHost } from '../../network/managed/network-policy'
import { probeTcpProxyEndpoint } from '../../network/managed/tcp-proxy-probe'
import { SHIELD_PROXY_TIMEOUT_MS } from './shield-kill-switch'
import {
  buildShieldNodeUrl,
  formatLocalProxyNodeName,
  isAutoDetectedLocalProxyName,
  resolveManagedNetworkLoopbackProxy,
  type ParsedLoopbackProxy
} from './shield-node-url'
import { TavroShieldBlockedError } from './shield-types'

export type ShieldLoopbackSyncStore = {
  load: () => Promise<ShieldSettings>
  upsertNode: (node: ShieldProxyNode) => Promise<ShieldSnapshot>
  getSnapshot: () => Promise<ShieldSnapshot>
  clearCachedHealthAndBlockedState: () => void
  recordBlockedReason: (reason: string) => void
}

type SnapshotBroadcastListener = (snapshot: ShieldSnapshot) => void
let snapshotBroadcastListener: SnapshotBroadcastListener | null = null

export function setShieldSnapshotBroadcastListener(
  listener: SnapshotBroadcastListener | null
): void {
  snapshotBroadcastListener = listener
}

export async function syncLocalProxyFromManagedNetwork(
  store: ShieldLoopbackSyncStore,
  next: Pick<ManagedNetworkSettings, 'proxyUrl' | 'claudeProxy'>,
  previous?: Pick<ManagedNetworkSettings, 'proxyUrl' | 'claudeProxy'>
): Promise<{ synced: boolean; nodesUpdated: number; snapshot: ShieldSnapshot }> {
  const current = await store.load()
  const { nodes, nodesUpdated } = computeSyncedLoopbackNodes(current.nodes, next, previous)
  if (nodesUpdated === 0) {
    return { synced: false, nodesUpdated: 0, snapshot: await store.getSnapshot() }
  }
  for (const node of nodes) {
    const prev = current.nodes.find((n) => n.id === node.id)
    if (
      prev &&
      (prev.name !== node.name ||
        prev.protocol !== node.protocol ||
        prev.host !== node.host ||
        prev.port !== node.port)
    ) {
      await store.upsertNode(node)
    }
  }
  store.clearCachedHealthAndBlockedState()
  invalidateSystemDnsCache()
  return { synced: true, nodesUpdated, snapshot: await store.getSnapshot() }
}

export async function syncLoopbackNodeById(
  store: ShieldLoopbackSyncStore,
  nodeId: string,
  target: ParsedLoopbackProxy
): Promise<ShieldProxyNode | undefined> {
  const current = await store.load()
  const existing = current.nodes.find((n) => n.id === nodeId)
  if (!existing || !loopbackHost(existing.host)) {
    return undefined
  }
  const nextNode: ShieldProxyNode = {
    ...existing,
    name: formatLocalProxyNodeName(target.host, target.port),
    protocol: target.protocol,
    host: target.host,
    port: target.port
  }
  await store.upsertNode(nextNode)
  store.clearCachedHealthAndBlockedState()
  invalidateSystemDnsCache()
  if (snapshotBroadcastListener) {
    snapshotBroadcastListener(await store.getSnapshot())
  }
  return nextNode
}

function sameLoopbackHost(a: string, b: string): boolean {
  const normA = normalizeHost(a)
  const normB = normalizeHost(b)
  if (normA === normB) {
    return true
  }
  return (
    (normA === 'localhost' && normB === '127.0.0.1') ||
    (normA === '127.0.0.1' && normB === 'localhost')
  )
}

export function computeSyncedLoopbackNodes(
  nodes: readonly ShieldProxyNode[],
  next: Pick<ManagedNetworkSettings, 'proxyUrl' | 'claudeProxy'>,
  previous?: Pick<ManagedNetworkSettings, 'proxyUrl' | 'claudeProxy'>
): { nodes: ShieldProxyNode[]; nodesUpdated: number } {
  const target = resolveManagedNetworkLoopbackProxy(next)
  if (!target) {
    return { nodes: nodes.map((n) => ({ ...n })), nodesUpdated: 0 }
  }
  const loopbackNodes = nodes.filter((n) => loopbackHost(n.host))
  if (loopbackNodes.length === 0) {
    return { nodes: nodes.map((n) => ({ ...n })), nodesUpdated: 0 }
  }
  const previousTarget = resolveManagedNetworkLoopbackProxy(previous)
  const nextName = formatLocalProxyNodeName(target.host, target.port)
  let nodesUpdated = 0
  const nextNodes = nodes.map((node) => {
    if (!loopbackHost(node.host)) {
      return node
    }
    const matchesPrevious =
      previousTarget !== null &&
      sameLoopbackHost(node.host, previousTarget.host) &&
      node.port === previousTarget.port
    const shouldSync =
      matchesPrevious || isAutoDetectedLocalProxyName(node.name) || loopbackNodes.length === 1
    if (!shouldSync) {
      return node
    }
    if (
      node.protocol === target.protocol &&
      normalizeHost(node.host) === target.host &&
      node.port === target.port &&
      node.name === nextName
    ) {
      return node
    }
    nodesUpdated += 1
    return {
      ...node,
      name: nextName,
      protocol: target.protocol,
      host: target.host,
      port: target.port
    }
  })
  return { nodes: nextNodes, nodesUpdated }
}

export async function readManagedNetworkProxyFromDisk(userDataDir: string): Promise<string | null> {
  try {
    const raw = await readFile(join(userDataDir, 'managed-network-settings.json'), 'utf8')
    const parsed = managedNetworkStateSchema.safeParse(JSON.parse(raw))
    if (!parsed.success) {
      return null
    }
    return resolveManagedNetworkLoopbackProxy(parsed.data.settings)?.url ?? null
  } catch {
    return null
  }
}

export async function resolveOrHealLoopbackNode(params: {
  node: ShieldProxyNode
  managedSettings: ManagedNetworkSettings | undefined
  store: ShieldLoopbackSyncStore
}): Promise<ShieldProxyNode> {
  const { node, managedSettings, store } = params
  if (!loopbackHost(node.host)) {
    return node
  }
  const nodeEndpoint = buildShieldNodeUrl(node)
  const nodeProbe = await probeTcpProxyEndpoint(nodeEndpoint, SHIELD_PROXY_TIMEOUT_MS)
  if (nodeProbe.reachable) {
    return node
  }
  const managedTarget = resolveManagedNetworkLoopbackProxy(managedSettings)
  const differsFromNode =
    managedTarget !== null &&
    (normalizeHost(node.host) !== managedTarget.host ||
      node.port !== managedTarget.port ||
      node.protocol !== managedTarget.protocol)
  if (managedTarget && differsFromNode) {
    const managedProbe = await probeTcpProxyEndpoint(managedTarget.url, SHIELD_PROXY_TIMEOUT_MS)
    if (managedProbe.reachable) {
      const syncedNode = await syncLoopbackNodeById(store, node.id, managedTarget)
      if (syncedNode) {
        return syncedNode
      }
    }
  }
  const err = new TavroShieldBlockedError(
    'SHIELD_PROXY_UNREACHABLE',
    `本机代理 (${node.host}:${node.port}) 无法连接，请检查代理软件是否已启动，或在「网络与隔离」面板点击「重新识别本机代理」`
  )
  store.recordBlockedReason(err.message)
  throw err
}
