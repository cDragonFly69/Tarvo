import { isIP } from 'node:net'
import type { ManagedNetworkSettings } from '../../../shared/network/managed-network'
import type { NetworkDeepAuditOptimizeActionId } from '../../../shared/security/network-deep-audit-types'

const BARE_HOST_PORT = /^(?:\[[^\]]+\]|[^/\s:@]+):\d{1,5}$/

export function normalizeStrictLocalProxyOrigin(raw: string | null | undefined): string | null {
  const trimmed = typeof raw === 'string' ? raw.trim() : ''
  if (!trimmed) {
    return null
  }
  const withScheme =
    !/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed) && BARE_HOST_PORT.test(trimmed)
      ? `http://${trimmed}`
      : trimmed
  let parsed: URL
  try {
    parsed = new URL(withScheme)
  } catch {
    return null
  }
  const host = parsed.hostname.toLowerCase() === 'localhost' ? '127.0.0.1' : parsed.hostname
  if (
    (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
    parsed.username ||
    parsed.password ||
    parsed.pathname !== '/' ||
    parsed.search ||
    parsed.hash ||
    !isIP(host.replace(/^\[|\]$/g, ''))
  ) {
    return null
  }
  parsed.hostname = host
  return parsed.origin
}

export async function resolveVerifiedLocalProxyOrigin(
  candidates: (string | null | undefined)[],
  isReachable?: (url: string) => Promise<boolean>
): Promise<string | null> {
  const unique: string[] = []
  for (const raw of candidates) {
    const normalized = normalizeStrictLocalProxyOrigin(raw)
    if (normalized && !unique.includes(normalized)) {
      unique.push(normalized)
    }
  }
  if (!isReachable) {
    return unique[0] ?? null
  }
  for (const origin of unique) {
    if (await isReachable(origin).catch(() => false)) {
      return origin
    }
  }
  return null
}

export function buildHardenedManagedSettings(
  prev: ManagedNetworkSettings,
  verifiedOrigin: string | null,
  keepPrevClaudeUrl: boolean
): {
  next: ManagedNetworkSettings
  actions: { action: NetworkDeepAuditOptimizeActionId; detail: string }[]
  skippedStrict: boolean
} {
  const next: ManagedNetworkSettings = {
    ...prev,
    claudeProxy: { ...prev.claudeProxy },
    blockedHosts: [...prev.blockedHosts],
    claudeAccountProxies: { ...prev.claudeAccountProxies }
  }
  const actions: { action: NetworkDeepAuditOptimizeActionId; detail: string }[] = []

  if (next.claudeProcessGuard === false) {
    next.claudeProcessGuard = true
    actions.push({ action: 'enable-claude-guard', detail: 'Claude 环境防护已开启' })
  }
  if (next.claudeTelemetryBlock === false) {
    next.claudeTelemetryBlock = true
    actions.push({ action: 'enable-telemetry-block', detail: '遥测拦截已开启' })
  }
  if (!next.claudeEncryptedDnsFallback || next.claudeDnsConsistencyGuard === false) {
    next.claudeEncryptedDnsFallback = true
    next.claudeDnsConsistencyGuard = true
    actions.push({ action: 'enable-encrypted-dns', detail: '加密 DNS 防护已开启' })
  }
  if (next.claudeIpLockPolicy === 'off') {
    next.claudeIpLockPolicy = 'strict-ip'
    actions.push({ action: 'trust-egress-baseline', detail: 'IP 漂移锁定已开启' })
  }
  const resolvedClaudeUrl =
    (keepPrevClaudeUrl ? normalizeStrictLocalProxyOrigin(next.claudeProxy.url) : null) ??
    verifiedOrigin
  if (next.claudeProxy.mode === 'direct' || next.claudeProxy.mode === 'inherit') {
    next.claudeProxy = resolvedClaudeUrl
      ? { mode: 'proxy', url: resolvedClaudeUrl }
      : { mode: 'auto', url: '' }
    actions.push({ action: 'enable-claude-guard', detail: 'Claude 托管代理已开启' })
  }
  let skippedStrict = false
  if (
    !next.strictProxy ||
    (verifiedOrigin && next.proxyUrl !== verifiedOrigin && !keepPrevClaudeUrl)
  ) {
    if (verifiedOrigin) {
      next.strictProxy = true
      next.proxyUrl = verifiedOrigin
      if (next.claudeProxy.mode !== 'proxy' || !keepPrevClaudeUrl) {
        next.claudeProxy = { mode: 'proxy', url: resolvedClaudeUrl ?? verifiedOrigin }
      }
      actions.push({
        action: 'enable-strict-proxy',
        detail: `严格代理 · ${verifiedOrigin.replace(/^https?:\/\//, '')}`
      })
    } else {
      skippedStrict = true
    }
  }
  return { next, actions, skippedStrict }
}
