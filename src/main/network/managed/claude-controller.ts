import type {
  ClaudeLeakHealthCheckItem,
  ClaudeLeakHealthReport,
  ManagedNetworkSettings
} from '../../../shared/network/managed-network'
import {
  ProxyControllerClient,
  PROXY_CONTROLLER_TIMEOUT_MS
} from '../../security/network-monitor/proxy-controller-client'
import {
  assertLoopbackControllerUrl,
  controllerRequest,
  isAutoSwitchKind,
  isSelectableCandidate,
  normalizeGroupKind,
  resolveLeafNode,
  selectPrimaryGroup,
  type ControllerEndpoint,
  type RawProxyEntry
} from '../../security/network-monitor/proxy-controller-protocol'

type Check = Pick<ClaudeLeakHealthReport, 'currentNode' | 'canRestoreNode'> & {
  item: ClaudeLeakHealthCheckItem
}
const DEFAULT_PORTS = [9090, 9097, 6171]

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}
function name(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() && value.length <= 256 ? value : undefined
}

function parseGroups(payload: unknown, surge: boolean): Record<string, RawProxyEntry> {
  const groups: Record<string, RawProxyEntry> = Object.create(null)
  if (!record(payload)) {
    return groups
  }
  const source = surge ? (payload.policy_groups ?? payload.groups ?? payload) : payload.proxies
  if (!source || typeof source !== 'object') {
    return groups
  }
  for (const [key, raw] of Object.entries(source)) {
    const entry = Array.isArray(raw) ? { policies: raw } : raw
    if (!record(entry)) {
      continue
    }
    const group = name(entry.name) ?? name(key)
    if (!group) {
      continue
    }
    const choices = entry.all ?? entry.policies ?? entry.options
    const members: unknown[] = Array.isArray(choices) ? choices : []
    const selected = members.find((item) => record(item) && item.selected === true)
    const now =
      name(entry.now ?? entry.selected ?? entry.policy) ??
      (record(selected) ? name(selected.name) : undefined)
    const all = members
      .map((item) => name(record(item) ? item.name : item))
      .filter((n): n is string => !!n)
    const type = name(entry.type ?? entry.policy_type)
    const kind = normalizeGroupKind(type)
    if (!all.length && kind !== 'other' && now) {
      all.push(now)
    }
    groups[group] = { type, now, all }
  }
  return groups
}

async function read(endpoint: ControllerEndpoint, path: string): Promise<unknown> {
  try {
    const response = await controllerRequest(endpoint, 'GET', path, PROXY_CONTROLLER_TIMEOUT_MS)
    return response.statusCode === 200 ? JSON.parse(response.text) : null
  } catch {
    // An unopened port or an unrelated local service is not a controller.
    return null
  }
}

async function inspect(
  endpoint: ControllerEndpoint,
  settings: ManagedNetworkSettings
): Promise<Check | null> {
  const clash = parseGroups(await read(endpoint, '/proxies'), false)
  const surge = !Object.keys(clash).length
  const groups = surge ? parseGroups(await read(endpoint, '/v1/policy_groups'), true) : clash
  const primary = selectPrimaryGroup(groups)
  if (!primary) {
    return null
  }
  const { name: group, entry } = primary
  if (surge && !entry.now) {
    const selection = await read(
      endpoint,
      `/v1/policy_groups/select?group_name=${encodeURIComponent(group)}`
    )
    if (record(selection)) {
      entry.now = name(selection.policy)
    }
  }
  const kind = normalizeGroupKind(entry.type)
  const { currentNode: node, autoGroupName } = resolveLeafNode(group, groups)
  const lock = settings.claudeNodeLock
  const selector = !surge && kind === 'selector'
  const canRestoreNode = !!(
    selector &&
    lock &&
    lock.origin === endpoint.origin &&
    lock.group === group &&
    entry.all?.includes(lock.node) &&
    isSelectableCandidate(lock.node, groups) &&
    entry.now !== lock.node
  )
  const auto = autoGroupName ?? (isAutoSwitchKind(kind) ? group : undefined)
  const fixed =
    node &&
    node !== group &&
    !auto &&
    isSelectableCandidate(node, groups) &&
    (kind === 'selector' || (surge && !entry.type && entry.now))
  const currentNode =
    selector && fixed && entry.now === node && entry.all?.includes(node)
      ? { origin: endpoint.origin, group, node }
      : undefined
  const changed =
    lock && (lock.origin !== endpoint.origin || lock.group !== group || lock.node !== node || auto)
  if (!auto && !fixed && !changed) {
    return null
  }
  return {
    currentNode,
    canRestoreNode,
    item: {
      id: 'proxy-node',
      status: auto || changed ? 'warn' : 'ok',
      summary: auto
        ? `检测到代理正在使用自动切节点策略（${auto}），建议切换为手动固定节点以防 IP 漂移`
        : changed
          ? '当前节点与锁定记录不一致'
          : `当前使用手动固定节点（${node}）`,
      detail: changed
        ? `锁定节点为「${lock.node}」，当前为「${node ?? '未知'}」。`
        : auto && node && node !== auto
          ? `当前节点为「${node}」。`
          : undefined
    }
  }
}

export async function checkClaudeController(
  settings: ManagedNetworkSettings,
  secret?: string
): Promise<Check> {
  const url = settings.claudeControllerUrl
  const results = await Promise.all(
    url
      ? [inspect({ ...assertLoopbackControllerUrl(url), secret }, settings)]
      : DEFAULT_PORTS.map((port) =>
          inspect(assertLoopbackControllerUrl(`127.0.0.1:${port}`), settings)
        )
  )
  return (
    results.find((result) => result !== null) ?? {
      item: {
        id: 'proxy-node',
        status: 'warn',
        summary: '未检测到代理软件控制端口，请确保在代理软件中手动固定节点'
      }
    }
  )
}

export async function restoreClaudeNode(
  settings: ManagedNetworkSettings,
  secret?: string
): Promise<boolean> {
  const lock = settings.claudeNodeLock
  if (!lock || !(await checkClaudeController(settings, secret)).canRestoreNode) {
    return false
  }
  const client = new ProxyControllerClient({
    endpoints: [{ url: lock.origin, secret: settings.claudeControllerUrl ? secret : undefined }]
  })
  const state = await client.pinNode({ groupName: lock.group, node: lock.node })
  return state.groupName === lock.group && state.selectedOption === lock.node && !state.isAutoSwitch
}
