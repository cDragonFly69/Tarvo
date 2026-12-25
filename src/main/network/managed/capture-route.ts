import { BlockList, isIP } from 'node:net'
import {
  getProxyBypassRulesFromEnvironment,
  getProxyUrlFromEnvironment,
  isProtectedAiDomain,
  normalizeProxyBypassRules,
  normalizeProxyUrl,
  type NetworkProxySettings
} from '../../../shared/network/network-proxy'
import type { MacosSystemProxyEnvironment } from '../macos-system-proxy-environment'
import { localListenerHost, normalizeHost, privateLanHost } from './network-policy'

export type CaptureUpstreamPolicy =
  | { kind: 'none' }
  | { kind: 'http'; proxyUrl: string; bypassRules: string }
  | { kind: 'unsupported'; reason: string }

export type CaptureRoute =
  | { route: 'direct' }
  | { route: 'proxy'; proxyUrl: string; proxyEndpoint: string }

type ParsedBypassRules = {
  all: boolean
  local: boolean
  hosts: { pattern: RegExp; port: number | null }[]
  ranges: BlockList
}

const bypassCache = new Map<string, ParsedBypassRules>()

function escapeRegExp(value: string): string {
  return value.replace(/[.+?^${}()|[\]\\]/g, '\\$&')
}

function hostRulePattern(rule: string): RegExp {
  const normalized = rule.startsWith('.') ? `*${rule}` : rule
  const body = normalized.split('*').map(escapeRegExp).join('.*')
  return new RegExp(`^${body}$`)
}

function splitHostPort(value: string): { host: string; port: number | null } {
  const bracketed = /^\[([^\]]+)\](?::(\d+))?$/.exec(value)
  if (bracketed) {
    return { host: bracketed[1]!, port: bracketed[2] ? Number(bracketed[2]) : null }
  }
  const hostPort = /^([^:]+):(\d+)$/.exec(value)
  if (hostPort) {
    return { host: hostPort[1]!, port: Number(hostPort[2]) }
  }
  return { host: value, port: null }
}

function parseBypassRules(raw: string): ParsedBypassRules {
  const cached = bypassCache.get(raw)
  if (cached) {
    return cached
  }
  const parsed: ParsedBypassRules = {
    all: false,
    local: false,
    hosts: [],
    ranges: new BlockList()
  }
  for (const entry of raw.split(/[;,\n]/)) {
    const cleaned = entry
      .trim()
      .replace(/^[a-z][a-z0-9+.-]*:\/\//i, '')
      .toLowerCase()
    if (!cleaned || cleaned === '<-loopback>') {
      continue
    }
    if (cleaned === '<local>') {
      parsed.local = true
      continue
    }
    if (cleaned === '*') {
      parsed.all = true
      continue
    }
    const cidr = /^\[?([0-9a-f.:]+)\]?\/(\d{1,3})$/.exec(cleaned)
    if (cidr && isIP(cidr[1]!)) {
      try {
        parsed.ranges.addSubnet(cidr[1]!, Number(cidr[2]), isIP(cidr[1]!) === 6 ? 'ipv6' : 'ipv4')
      } catch {
        // Ignore malformed CIDR entries; a bad rule must not widen direct access.
      }
      continue
    }
    const { host, port } = splitHostPort(cleaned)
    if (!host) {
      continue
    }
    parsed.hosts.push({
      pattern: hostRulePattern(host),
      port: port && port > 0 && port < 65536 ? port : null
    })
  }
  if (bypassCache.size >= 8) {
    bypassCache.clear()
  }
  bypassCache.set(raw, parsed)
  return parsed
}

export function hostMatchesBypassRules(host: string, port: number, rawRules: string): boolean {
  if (!rawRules.trim() || isProtectedAiDomain(host)) {
    return false
  }
  const { all, local, hosts, ranges } = parseBypassRules(rawRules)
  if (all) {
    return true
  }
  const name = normalizeHost(host)
  const family = isIP(name)
  if (family && ranges.check(name, family === 6 ? 'ipv6' : 'ipv4')) {
    return true
  }
  if (local && !family && !name.includes('.')) {
    return true
  }
  return hosts.some((rule) => (rule.port === null || rule.port === port) && rule.pattern.test(name))
}

function httpProxyPolicy(proxyUrl: string, bypassRules: string): CaptureUpstreamPolicy {
  const normalized = normalizeProxyUrl(proxyUrl)
  if (!normalized.ok || !normalized.value) {
    return { kind: 'unsupported', reason: 'invalid-proxy' }
  }
  let parsed: URL
  try {
    parsed = new URL(normalized.value)
  } catch {
    return { kind: 'unsupported', reason: 'invalid-proxy' }
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    return { kind: 'unsupported', reason: 'unsupported-proxy-scheme' }
  }
  return {
    kind: 'http',
    proxyUrl: normalized.value,
    bypassRules: normalizeProxyBypassRules(bypassRules)
  }
}

function parseProxySetting(value: string | null | undefined): CaptureUpstreamPolicy | null {
  if (!value?.trim()) {
    return null
  }
  const normalized = normalizeProxyUrl(value)
  if (!normalized.ok || !normalized.value) {
    return { kind: 'unsupported', reason: 'invalid-proxy' }
  }
  return httpProxyPolicy(normalized.value, '')
}

export function selectCaptureUpstreamPolicy(input: {
  proxySettings: NetworkProxySettings | null
  env: Record<string, string | undefined>
  systemProxy?: MacosSystemProxyEnvironment
  targetProtocol?: 'http' | 'https'
}): CaptureUpstreamPolicy {
  if (input.proxySettings?.httpProxyUrl?.trim()) {
    const policy = parseProxySetting(input.proxySettings.httpProxyUrl)
    if (policy) {
      return policy.kind === 'http'
        ? {
            ...policy,
            bypassRules: normalizeProxyBypassRules(input.proxySettings.httpProxyBypassRules)
          }
        : policy
    }
  }
  const system = input.systemProxy
  if (system?.kind === 'environment') {
    const key =
      input.targetProtocol === 'http'
        ? ['HTTP_PROXY', 'http_proxy', 'HTTPS_PROXY', 'https_proxy', 'ALL_PROXY', 'all_proxy']
        : ['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy', 'ALL_PROXY', 'all_proxy']
    const raw = key.map((name) => system.env[name]).find(Boolean)
    if (raw) {
      const policy = parseProxySetting(raw)
      if (policy) {
        return policy.kind === 'http'
          ? { ...policy, bypassRules: normalizeProxyBypassRules(system.env.NO_PROXY ?? '') }
          : policy
      }
    }
  }
  const envProxy = getProxyUrlFromEnvironment(input.env)
  if (envProxy.ok && envProxy.value) {
    return httpProxyPolicy(envProxy.value, getProxyBypassRulesFromEnvironment(input.env))
  }
  if (system && system.kind !== 'none' && system.kind !== 'environment') {
    return { kind: 'unsupported', reason: `system-proxy-${system.reason}` }
  }
  if (!envProxy.ok) {
    return { kind: 'unsupported', reason: 'invalid-environment-proxy' }
  }
  return { kind: 'none' }
}

export function resolveCaptureRoute(input: {
  host: string
  port: number
  targetProtocol?: 'http' | 'https'
  proxySettings: NetworkProxySettings | null
  env: Record<string, string | undefined>
  systemProxy?: MacosSystemProxyEnvironment
}): CaptureRoute {
  if (localListenerHost(input.host) || privateLanHost(input.host)) {
    return { route: 'direct' }
  }
  const policy = selectCaptureUpstreamPolicy(input)
  if (policy.kind !== 'http') {
    return { route: 'direct' }
  }
  if (hostMatchesBypassRules(input.host, input.port, policy.bypassRules)) {
    return { route: 'direct' }
  }
  let endpoint: string
  try {
    const url = new URL(policy.proxyUrl)
    endpoint = `${url.protocol}//${url.host}`
  } catch {
    return { route: 'direct' }
  }
  return { route: 'proxy', proxyUrl: policy.proxyUrl, proxyEndpoint: endpoint }
}
