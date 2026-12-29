import type {
  ClaudeEgressAlertDetail,
  ClaudeProxyBlockReason,
  ClaudeProxyGuardState
} from '../../../shared/network/managed-network'
import { TavroShieldBlockedError } from '../../security/shield/shield-types'
import type { ClaudeEgressCheckPolicy, ClaudeEgressGuard } from './claude-egress-guard'
import { invalidateSystemDnsCache } from './claude-leak-health'
import {
  plainBlockReasonMessage,
  sanitizeProxyUrl,
  type ClaudeBlockedRequestContext
} from './claude-proxy-blocked-log'
import type { ProxyLivenessResult } from './claude-proxy-liveness-probe'

export function isEgressBlockReason(reason: ClaudeProxyBlockReason | null | undefined): boolean {
  return (
    reason === 'country-jump' ||
    reason === 'ip-change' ||
    reason === 'dns-mismatch' ||
    reason === 'restricted-region'
  )
}

export function isProxyConnectivityBlockReason(
  reason: ClaudeProxyBlockReason | null | undefined
): boolean {
  return reason === 'proxy-unreachable' || reason === 'proxy-stalled' || reason === 'proxy-missing'
}

export function canTrustEgressBlockReason(
  reason: ClaudeProxyBlockReason | null | undefined
): boolean {
  return reason === 'country-jump' || reason === 'ip-change' || reason === 'egress-anomaly'
}

export async function runEgressAllowanceCheck(input: {
  egressGuard: ClaudeEgressGuard
  proxyEndpoint: string
  context?: ClaudeBlockedRequestContext
  getEgressPolicy?: () => ClaudeEgressCheckPolicy
  onTrip: (
    reason: ClaudeProxyBlockReason,
    proxyEndpoint: string,
    context: ClaudeBlockedRequestContext | undefined,
    detail: ClaudeEgressAlertDetail
  ) => void
}): Promise<void> {
  const policy = input.getEgressPolicy?.() ?? {
    claudeIpLockPolicy: 'strict-ip' as const,
    claudeDnsConsistencyGuard: true
  }
  const decision = await input.egressGuard.check({
    proxyUrl: input.proxyEndpoint,
    scope: 'claude',
    policy
  })
  if (decision.allowed) {
    return
  }
  input.onTrip(decision.reason, input.proxyEndpoint, input.context, decision.detail)
  throw new TavroShieldBlockedError(
    'SHIELD_PROXY_UNREACHABLE',
    plainBlockReasonMessage(decision.reason, decision.detail)
  )
}

export async function runSystemResumeProbe(input: {
  egressGuard?: ClaudeEgressGuard
  isDisposed: () => boolean
  isProtectionEnabled: () => boolean
  resolveProxyEndpoint: () => Promise<string | null>
  runProbe: (endpoint: string) => Promise<ProxyLivenessResult>
  clearSuspending: () => void
  clearBlock: (endpoint?: string) => void
  trip: (reason: ClaudeProxyBlockReason, endpoint: string | null) => void
}): Promise<void> {
  input.egressGuard?.invalidateCache()
  invalidateSystemDnsCache()
  if (input.isDisposed() || !input.isProtectionEnabled()) {
    input.clearSuspending()
    if (!input.isDisposed()) {
      input.clearBlock()
    }
    return
  }
  const endpoint = await input.resolveProxyEndpoint().catch(() => null)
  if (input.isDisposed()) {
    input.clearSuspending()
    return
  }
  if (!endpoint) {
    input.clearSuspending()
    input.trip('proxy-missing', null)
    return
  }
  const probe = await input.runProbe(endpoint)
  input.clearSuspending()
  if (input.isDisposed()) {
    return
  }
  if (probe.responsive) {
    input.clearBlock(endpoint)
  } else {
    input.trip(probe.error === 'ETIMEDOUT' ? 'proxy-stalled' : 'proxy-unreachable', endpoint)
  }
}

export async function runGuardRecoveryProbe(input: {
  resolveProxyEndpoint: () => Promise<string | null>
  runProbe: (endpoint: string) => Promise<ProxyLivenessResult>
  egressGuard?: ClaudeEgressGuard
  getEgressPolicy?: () => ClaudeEgressCheckPolicy
  currentReason: ClaudeProxyBlockReason | null
  isStillBlocked: () => boolean
  onNeedsSuggestedProxy: (failedEndpoint: string | null) => void
  onEgressStillBlocked: (reason: ClaudeProxyBlockReason, detail: ClaudeEgressAlertDetail) => void
  onRecovered: (endpoint: string) => void
}): Promise<void> {
  const endpoint = await input.resolveProxyEndpoint().catch(() => null)
  if (!input.isStillBlocked()) {
    return
  }
  if (!endpoint) {
    input.onNeedsSuggestedProxy(null)
    return
  }
  const probe = await input.runProbe(endpoint)
  if (!input.isStillBlocked()) {
    return
  }
  if (!probe.responsive) {
    input.onNeedsSuggestedProxy(endpoint)
    return
  }
  if (input.egressGuard && isEgressBlockReason(input.currentReason)) {
    const policy = input.getEgressPolicy?.() ?? {
      claudeIpLockPolicy: 'strict-ip' as const,
      claudeDnsConsistencyGuard: true
    }
    const decision = await input.egressGuard.check({
      proxyUrl: endpoint,
      scope: 'claude',
      policy,
      bypassCache: true
    })
    if (!decision.allowed) {
      input.onEgressStillBlocked(decision.reason, decision.detail)
      return
    }
  }
  input.onRecovered(endpoint)
}

export async function runSingleProxyLivenessProbe(input: {
  resolveProxyEndpoint: () => Promise<string | null>
  runProbe: (endpoint: string) => Promise<ProxyLivenessResult>
  isStillOpen: () => boolean
  trip: (reason: ClaudeProxyBlockReason, endpoint: string | null) => void
}): Promise<void> {
  const endpoint = await input.resolveProxyEndpoint().catch(() => null)
  if (!input.isStillOpen()) {
    return
  }
  if (!endpoint) {
    input.trip('proxy-missing', null)
    return
  }
  const probe = await input.runProbe(endpoint)
  if (input.isStillOpen() && !probe.responsive) {
    input.trip(probe.error === 'ETIMEDOUT' ? 'proxy-stalled' : 'proxy-unreachable', endpoint)
  }
}

import { ownsManagedEndpoint } from './network-listeners'
import { detectSystemHttpProxy } from './system-proxy-probe'

function normalizeOriginKey(raw: string | null | undefined): string | null {
  const sanitized = sanitizeProxyUrl(raw)
  if (!sanitized) {
    return null
  }
  try {
    return new URL(sanitized).origin.toLowerCase()
  } catch {
    return sanitized.toLowerCase()
  }
}

export function createDefaultSuggestedSystemProxyDetector(input: {
  getEndpoints?: () => Iterable<string>
  probeProxy: (proxyUrl: string, timeoutMs: number) => Promise<ProxyLivenessResult>
}): (failedProxyUrl: string | null) => Promise<string | null> {
  if (process.env.VITEST) {
    return async () => null
  }
  return async (failedProxyUrl: string | null): Promise<string | null> => {
    const detected = await detectSystemHttpProxy().catch(() => null)
    if (!detected) {
      return null
    }
    if (input.getEndpoints && ownsManagedEndpoint(input.getEndpoints(), detected)) {
      return null
    }
    const failedKey = normalizeOriginKey(failedProxyUrl)
    const detectedKey = normalizeOriginKey(detected)
    if (!detectedKey || detectedKey === failedKey) {
      return null
    }
    const probe = await input.probeProxy(detected, 1_500).catch(() => ({ responsive: false }))
    return probe.responsive ? detected : null
  }
}

export async function probeSuggestedSystemProxyUpdate(input: {
  failedEndpoint: string | null
  detectSuggestedSystemProxy: (failedProxyUrl: string | null) => Promise<string | null>
  state: () => ClaudeProxyGuardState
  isDisposed: () => boolean
  applySuggested: (sanitized: string | null) => void
}): Promise<void> {
  const detected = await input.detectSuggestedSystemProxy(input.failedEndpoint).catch(() => null)
  const sanitized = sanitizeProxyUrl(detected)
  const current = input.state()
  if (input.isDisposed() || !current.blocked) {
    return
  }
  if (sanitized !== (current.suggestedSystemProxyUrl ?? null)) {
    input.applySuggested(sanitized)
  }
}
