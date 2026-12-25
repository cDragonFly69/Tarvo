import { runProcess } from '@tavro/process-host'
import {
  getProxyBypassRulesFromEnvironment,
  getProxyUrlFromEnvironment,
  isDisallowedNoProxyRule,
  normalizeProxyUrl,
  type NetworkProxySettings
} from '../../shared/network/network-proxy'
import { readNetworkProxySettings } from '../browser/network/execution-routes/browser-network-proxy-settings-source'
import { captureChannelForProvider } from '../network/managed/capture-channels'
import {
  captureProxyEndpoint,
  isManagedNetworkProtectionActive,
  managedClaudeProxy,
  protectedProxyEndpoint
} from '../network/managed/network-desktop'
import {
  parseMacosSystemProxyEnvironment,
  type MacosSystemProxyEnvironment
} from '../network/macos-system-proxy-environment'
import type { MainHttpClient } from '../network/http-client'
import type { ResolvedCcSwitchProvider } from './cc-switch-provider'

const MACOS_PROXY_CACHE_MS = 5000
const IMPLICIT_LOOPBACK_BYPASS = ['localhost', '127.0.0.1', '::1'] as const

export type BridgeNetworkDecision =
  | { mode: 'native'; proxyURL?: string; proxyBypass?: string }
  | { mode: 'delegate' }

export type BridgeNetworkInput = {
  provider: Pick<ResolvedCcSwitchProvider, 'app' | 'baseURL'>
  env?: Record<string, string | undefined>
  settings?: NetworkProxySettings | null
  platform?: NodeJS.Platform
  managedClaudeEndpoint?: string
  managedProtectionActive?: boolean
  managedProtectedEndpoint?: string
  readMacosSystemProxy?: () => MacosSystemProxyEnvironment
}

let macosProxyCache: { at: number; result: MacosSystemProxyEnvironment } | undefined

export function invalidateBridgeNetworkCache(): void {
  macosProxyCache = undefined
  pendingRead = undefined
}

function bypassRuleAllowed(rule: string): boolean {
  if (rule.startsWith('<')) {
    return false
  }
  if (!rule.includes('*')) {
    return /^[A-Za-z0-9._:/-]+$/.test(rule)
  }
  if (rule === '*') {
    return true
  }
  return rule.startsWith('*.') && /^[A-Za-z0-9.-]+$/.test(rule.slice(2))
}

export function normalizeBridgeProxyBypassForRust(
  raw: string | null | undefined,
  implicitLoopback = true
): string | null {
  const rules = (raw ?? '')
    .split(/[;,\n]/)
    .map((rule) => rule.trim())
    .filter(Boolean)
  const normalized: string[] = []
  for (const rule of rules) {
    if (isDisallowedNoProxyRule(rule)) {
      continue
    }
    if (!bypassRuleAllowed(rule)) {
      return null
    }
    const converted = rule.startsWith('*.') ? rule.slice(1) : rule
    if (!normalized.includes(converted)) {
      normalized.push(converted)
    }
  }
  if (implicitLoopback) {
    for (const rule of IMPLICIT_LOOPBACK_BYPASS) {
      if (!normalized.includes(rule)) {
        normalized.push(rule)
      }
    }
  }
  return normalized.join(',')
}

function targetProtocol(baseURL: string): 'http:' | 'https:' | undefined {
  try {
    const protocol = new URL(baseURL).protocol
    return protocol === 'http:' || protocol === 'https:' ? protocol : undefined
  } catch {
    return undefined
  }
}

let pendingRead: Promise<MacosSystemProxyEnvironment> | undefined
function cachedSystemProxy(): MacosSystemProxyEnvironment {
  if (macosProxyCache && Date.now() - macosProxyCache.at < MACOS_PROXY_CACHE_MS) {
    return macosProxyCache.result
  }
  return { kind: 'unavailable', reason: 'read-failed' }
}

export async function refreshBridgeNetworkCache(): Promise<void> {
  if (
    process.platform !== 'darwin' ||
    (macosProxyCache && Date.now() - macosProxyCache.at < MACOS_PROXY_CACHE_MS)
  ) {
    return
  }
  const read = (pendingRead ??= readMacosSystemProxy())
  const result = await read
  if (pendingRead === read) {
    pendingRead = undefined
    macosProxyCache = { at: Date.now(), result }
  }
}
async function readMacosSystemProxy(): Promise<MacosSystemProxyEnvironment> {
  let result: MacosSystemProxyEnvironment
  try {
    const completed = await runProcess({
      program: '/usr/sbin/scutil',
      args: ['--proxy'],
      timeoutMs: 1500,
      maxOutputBytes: 64 * 1024
    })
    result =
      completed.code === 0 &&
      !completed.signal &&
      !completed.timedOut &&
      !completed.outputTruncated &&
      typeof completed.stdout === 'string'
        ? parseMacosSystemProxyEnvironment(completed.stdout)
        : { kind: 'unavailable', reason: 'read-failed' }
  } catch {
    result = { kind: 'unavailable', reason: 'read-failed' }
  }
  return result
}

export function decideBridgeNetwork(input: BridgeNetworkInput): BridgeNetworkDecision {
  if (input.managedClaudeEndpoint) {
    return { mode: 'native', proxyURL: input.managedClaudeEndpoint }
  }
  if (input.managedProtectionActive) {
    return input.managedProtectedEndpoint
      ? { mode: 'native', proxyURL: input.managedProtectedEndpoint }
      : { mode: 'delegate' }
  }
  const settings = input.settings ?? null
  if (settings?.httpProxyUrl?.trim()) {
    const configured = normalizeProxyUrl(settings.httpProxyUrl)
    if (!configured.ok || !configured.value) {
      return { mode: 'delegate' }
    }
    const proxyBypass = normalizeBridgeProxyBypassForRust(settings.httpProxyBypassRules)
    if (proxyBypass === null) {
      return { mode: 'delegate' }
    }
    return { mode: 'native', proxyURL: configured.value, proxyBypass }
  }
  const env = input.env ?? process.env
  const envProxy = getProxyUrlFromEnvironment(env)
  if (!envProxy.ok) {
    return { mode: 'delegate' }
  }
  if (envProxy.value) {
    const proxyBypass = normalizeBridgeProxyBypassForRust(getProxyBypassRulesFromEnvironment(env))
    if (proxyBypass === null) {
      return { mode: 'delegate' }
    }
    return { mode: 'native', proxyURL: envProxy.value, proxyBypass }
  }
  if ((input.platform ?? process.platform) === 'darwin') {
    const system = (input.readMacosSystemProxy ?? cachedSystemProxy)()
    if (system.kind === 'none') {
      return { mode: 'native' }
    }
    if (system.kind !== 'environment' || system.omittedBypassRules > 0) {
      return { mode: 'delegate' }
    }
    const scheme = targetProtocol(input.provider.baseURL)
    const proxy =
      scheme === 'https:'
        ? system.env.HTTPS_PROXY
        : scheme === 'http:'
          ? system.env.HTTP_PROXY
          : undefined
    if (!proxy) {
      return { mode: 'native' }
    }
    const proxyBypass = normalizeBridgeProxyBypassForRust(system.env.NO_PROXY)
    if (proxyBypass === null) {
      return { mode: 'delegate' }
    }
    return { mode: 'native', proxyURL: proxy, proxyBypass }
  }
  return { mode: 'native' }
}

export function preferCaptureBridgeDecision(
  decision: BridgeNetworkDecision,
  captureEndpoint: string | undefined
): BridgeNetworkDecision {
  if (decision.mode !== 'native' || !captureEndpoint) {
    return decision
  }
  return {
    mode: 'native',
    proxyURL: captureEndpoint,
    proxyBypass: IMPLICIT_LOOPBACK_BYPASS.join(',')
  }
}

export function resolveBridgeNetworkDecision(
  provider: ResolvedCcSwitchProvider,
  http: MainHttpClient
): BridgeNetworkDecision {
  const claudeEndpoint =
    provider.app === 'claude' && http.fetchClaude ? managedClaudeProxy()?.endpoint : undefined
  let managedProtectionActive = false
  let managedProtectedEndpoint: string | undefined
  if (isManagedNetworkProtectionActive()) {
    managedProtectionActive = true
    try {
      managedProtectedEndpoint = protectedProxyEndpoint('app')
    } catch {
      return { mode: 'delegate' }
    }
  }
  const decision = decideBridgeNetwork({
    provider,
    env: process.env,
    settings: readNetworkProxySettings(),
    platform: process.platform,
    managedClaudeEndpoint: claudeEndpoint,
    managedProtectionActive,
    managedProtectedEndpoint,
    readMacosSystemProxy: cachedSystemProxy
  })
  const claudeManaged =
    provider.app === 'claude' && Boolean(http.fetchClaude) && managedClaudeProxy() !== undefined
  return preferCaptureBridgeDecision(
    decision,
    captureProxyEndpoint(captureChannelForProvider(provider, { claudeRoute: claudeManaged }))
  )
}
