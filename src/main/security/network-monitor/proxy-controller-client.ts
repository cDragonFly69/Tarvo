import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import type {
  PinProxyNodeRequest,
  ProxyControllerState
} from '../../../shared/security/network-monitor-types'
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

export { assertLoopbackControllerUrl, parseLocalControllerConfig }

export const PROXY_CONTROLLER_TIMEOUT_MS = 1_200
export const COMMON_PROXY_CONTROLLER_PORTS = [9090, 9097, 9095, 9091, 9999, 10810] as const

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

type PinnedOriginRecord = {
  previousSelection: string
  pinnedNode: string
}

export type ProxyControllerClientOptions = {
  homeDir?: string
  env?: NodeJS.ProcessEnv
  timeoutMs?: number
  ports?: readonly number[]
  readTextFile?: (filePath: string) => Promise<string | null>
  /** Explicit endpoints for tests or direct callers; still strictly loopback-validated. */
  endpoints?: readonly { url: string; secret?: string }[]
}

const UNAVAILABLE_STATE: ProxyControllerState = {
  available: false,
  isAutoSwitch: false,
  candidateNodes: [],
  isPinned: false
}

async function defaultReadTextFile(filePath: string): Promise<string | null> {
  try {
    return await readFile(filePath, 'utf8')
  } catch {
    return null
  }
}

export class ProxyControllerClient {
  private readonly homeDir: string
  private readonly env: NodeJS.ProcessEnv
  private readonly timeoutMs: number
  private readonly ports: readonly number[]
  private readonly readTextFile: (filePath: string) => Promise<string | null>
  private readonly explicitEndpoints?: readonly { url: string; secret?: string }[]
  private lastEndpoint: ControllerEndpoint | null = null
  private readonly pinnedOriginals = new Map<string, PinnedOriginRecord>()

  constructor(options: ProxyControllerClientOptions = {}) {
    this.homeDir = options.homeDir ?? homedir()
    this.env = options.env ?? process.env
    this.timeoutMs = options.timeoutMs ?? PROXY_CONTROLLER_TIMEOUT_MS
    this.ports = options.ports ?? COMMON_PROXY_CONTROLLER_PORTS
    this.readTextFile = options.readTextFile ?? defaultReadTextFile
    this.explicitEndpoints = options.endpoints
  }

  private async collectCandidateEndpoints(): Promise<ControllerEndpoint[]> {
    const seen = new Set<string>()
    const results: ControllerEndpoint[] = []
    const add = (url: string, secret?: string, strict = false): void => {
      try {
        const validated = assertLoopbackControllerUrl(url)
        const key = `${validated.origin}\0${secret ?? ''}`
        if (seen.has(key)) {
          return
        }
        seen.add(key)
        results.push({ ...validated, ...(secret ? { secret } : {}) })
      } catch (error) {
        if (strict) {
          throw error
        }
      }
    }

    if (this.explicitEndpoints) {
      for (const item of this.explicitEndpoints) {
        add(item.url, item.secret, true)
      }
      return results
    }

    if (this.lastEndpoint) {
      add(this.lastEndpoint.origin, this.lastEndpoint.secret)
    }

    const envUrl = this.env.TAVRO_PROXY_CONTROLLER_URL?.trim()
    const envSecret = this.env.TAVRO_PROXY_CONTROLLER_SECRET?.trim() || undefined
    if (envUrl) {
      add(envUrl, envSecret, true)
      if (this.env.TAVRO_PROXY_CONTROLLER_ONLY === '1') {
        return results
      }
    }

    const configReads = await Promise.all(
      CONFIG_RELATIVE_PATHS.map(async (rel) => {
        const fullPath = path.join(this.homeDir, rel)
        const text = await this.readTextFile(fullPath)
        return text ? parseLocalControllerConfig(fullPath, text) : null
      })
    )
    for (const found of configReads) {
      if (found) {
        add(found.url, found.secret)
      }
    }

    for (const port of this.ports) {
      add(`http://127.0.0.1:${port}`)
    }
    return results
  }

  private async fetchProxies(
    endpoint: ControllerEndpoint
  ): Promise<Record<string, RawProxyEntry> | null> {
    try {
      const response = await controllerRequest(endpoint, 'GET', '/proxies', this.timeoutMs)
      if (response.statusCode !== 200) {
        return null
      }
      const parsed = JSON.parse(response.text) as { proxies?: Record<string, RawProxyEntry> }
      if (!parsed || typeof parsed.proxies !== 'object' || parsed.proxies === null) {
        return null
      }
      return parsed.proxies
    } catch {
      return null
    }
  }

  private buildState(
    endpoint: ControllerEndpoint,
    proxies: Record<string, RawProxyEntry>,
    preferredGroupName?: string
  ): ProxyControllerState {
    const primary = selectPrimaryGroup(proxies, preferredGroupName)
    if (!primary) {
      return { ...UNAVAILABLE_STATE }
    }
    const groupKind = normalizeGroupKind(primary.entry.type)
    const selectedOption = primary.entry.now
    const resolved = resolveLeafNode(
      isAutoSwitchKind(groupKind) ? primary.name : selectedOption,
      proxies
    )
    const allOptions = primary.entry.all ?? []
    const concreteNodes = allOptions.filter((name) => isSelectableCandidate(name, proxies))
    const fallbackNodes =
      concreteNodes.length > 0
        ? concreteNodes
        : allOptions.filter((name) => !BUILTIN_PROXY_NAMES.has(name.toUpperCase()))

    const pinKey = `${endpoint.origin}\0${primary.name}`
    const pinnedRecord = this.pinnedOriginals.get(pinKey)
    const isPinned = Boolean(
      pinnedRecord &&
      selectedOption &&
      selectedOption === pinnedRecord.pinnedNode &&
      selectedOption !== pinnedRecord.previousSelection
    )
    if (pinnedRecord && !isPinned) {
      this.pinnedOriginals.delete(pinKey)
    }

    return {
      available: true,
      controllerType: 'clash',
      groupName: primary.name,
      groupKind,
      isAutoSwitch: isAutoSwitchKind(groupKind) || Boolean(resolved.autoGroupName),
      ...(resolved.autoGroupName ? { autoGroupName: resolved.autoGroupName } : {}),
      ...(resolved.currentNode ? { currentNode: resolved.currentNode } : {}),
      ...(selectedOption ? { selectedOption } : {}),
      candidateNodes: fallbackNodes,
      isPinned,
      ...(isPinned && pinnedRecord ? { previousSelection: pinnedRecord.previousSelection } : {})
    }
  }

  async getState(preferredGroupName?: string): Promise<ProxyControllerState> {
    const candidates = await this.collectCandidateEndpoints()
    for (const endpoint of candidates) {
      const proxies = await this.fetchProxies(endpoint)
      if (!proxies) {
        continue
      }
      this.lastEndpoint = endpoint
      return this.buildState(endpoint, proxies, preferredGroupName)
    }
    this.lastEndpoint = null
    return { ...UNAVAILABLE_STATE }
  }

  async pinNode(request: PinProxyNodeRequest = {}): Promise<ProxyControllerState> {
    return (await this.pinNodeDetailed(request)).state
  }

  async pinNodeDetailed(
    request: PinProxyNodeRequest = {}
  ): Promise<{ state: ProxyControllerState; changed: boolean }> {
    const candidates = await this.collectCandidateEndpoints()
    let activeEndpoint: ControllerEndpoint | null = null
    let proxies: Record<string, RawProxyEntry> | null = null
    for (const endpoint of candidates) {
      const fetched = await this.fetchProxies(endpoint)
      if (fetched) {
        activeEndpoint = endpoint
        proxies = fetched
        this.lastEndpoint = endpoint
        break
      }
    }
    if (!activeEndpoint || !proxies) {
      this.lastEndpoint = null
      return { state: { ...UNAVAILABLE_STATE }, changed: false }
    }

    const currentState = this.buildState(activeEndpoint, proxies, request.groupName)
    const groupName = currentState.groupName
    if (
      !currentState.available ||
      !groupName ||
      (request.groupName && request.groupName !== groupName)
    ) {
      return { state: currentState, changed: false }
    }
    const pinKey = `${activeEndpoint.origin}\0${groupName}`
    if (request.restore) {
      const original = this.pinnedOriginals.get(pinKey)
      if (!original) {
        return { state: currentState, changed: false }
      }
      const res = await controllerRequest(
        activeEndpoint,
        'PUT',
        `/proxies/${encodeURIComponent(groupName)}`,
        this.timeoutMs,
        { name: original.previousSelection }
      )
      if (res.statusCode < 200 || res.statusCode >= 300) {
        throw new Error(`Proxy controller rejected restore (HTTP ${res.statusCode}).`)
      }
      this.pinnedOriginals.delete(pinKey)
      const updated = await this.fetchProxies(activeEndpoint)
      return {
        state: updated ? this.buildState(activeEndpoint, updated, groupName) : currentState,
        changed: true
      }
    }

    const targetNode = (request.node?.trim() || currentState.currentNode || '').trim()
    if (!targetNode) {
      throw new Error('No active proxy node available to pin.')
    }
    const groupAll = proxies[groupName]?.all ?? []
    if (groupAll.length > 0 && !groupAll.includes(targetNode)) {
      throw new Error(`Node "${targetNode}" is not selectable in group "${groupName}".`)
    }

    const prev = this.pinnedOriginals.get(pinKey)?.previousSelection
    const previousSelection = prev ?? currentState.selectedOption ?? targetNode
    const res = await controllerRequest(
      activeEndpoint,
      'PUT',
      `/proxies/${encodeURIComponent(groupName)}`,
      this.timeoutMs,
      { name: targetNode }
    )
    if (res.statusCode < 200 || res.statusCode >= 300) {
      throw new Error(`Proxy controller rejected node pin (HTTP ${res.statusCode}).`)
    }
    if (previousSelection !== targetNode) {
      this.pinnedOriginals.set(pinKey, { previousSelection, pinnedNode: targetNode })
    }
    const updated = await this.fetchProxies(activeEndpoint)
    return {
      state: updated ? this.buildState(activeEndpoint, updated, groupName) : currentState,
      changed: currentState.selectedOption !== targetNode
    }
  }

  resetForTests(): void {
    this.lastEndpoint = null
    this.pinnedOriginals.clear()
  }
}

let sharedClient: ProxyControllerClient | null = null

export function getProxyControllerClient(): ProxyControllerClient {
  return (sharedClient ??= new ProxyControllerClient())
}

export function resetProxyControllerClientForTests(): void {
  sharedClient?.resetForTests()
  sharedClient = null
}
