import { connect } from 'node:net'
import {
  getProxyUrlFromEnvironment,
  normalizeProxyUrl,
  parseManualProxyInput,
  redactProxyUrl,
  type ProxyProbeCandidate,
  type ProxyProbeResult
} from '../../../shared/network/network-proxy'
import { readNetworkProxySettings } from '../../browser/network/execution-routes/browser-network-proxy-settings-source'
import { normalizeHost } from './network-policy'
import { detectSystemHttpProxy } from './system-proxy-probe'

const DEFAULT_PROBE_TIMEOUT_MS = 5_000
const LOCAL_CANDIDATE_TIMEOUT_MS = 350
const COMMON_LOCAL_PROXY_ENDPOINTS = [
  'http://127.0.0.1:7890',
  'http://127.0.0.1:7897',
  'http://127.0.0.1:10808',
  'http://127.0.0.1:6152'
] as const

type TcpProbeOutcome = {
  reachable: boolean
  latencyMs: number | null
  error?: string
}

function defaultPortForProtocol(protocol: string): number {
  if (protocol === 'https:') {
    return 443
  }
  if (protocol === 'socks:' || protocol === 'socks4:' || protocol === 'socks5:') {
    return 1080
  }
  return 80
}

export function probeTcpProxyEndpoint(
  proxyUrl: string,
  timeoutMs = DEFAULT_PROBE_TIMEOUT_MS
): Promise<TcpProbeOutcome> {
  let url: URL
  try {
    url = new URL(proxyUrl)
  } catch {
    return Promise.resolve({ reachable: false, latencyMs: null, error: 'Invalid proxy URL.' })
  }
  const host = normalizeHost(url.hostname)
  const port = Number(url.port || defaultPortForProtocol(url.protocol))
  if (!host || !Number.isInteger(port) || port < 1 || port > 65535) {
    return Promise.resolve({ reachable: false, latencyMs: null, error: 'Invalid proxy endpoint.' })
  }
  const startedAt = Date.now()
  return new Promise((resolve) => {
    const socket = connect({ host, port })
    let settled = false
    const finish = (outcome: TcpProbeOutcome): void => {
      if (settled) {
        return
      }
      settled = true
      clearTimeout(timer)
      socket.destroy()
      resolve(outcome)
    }
    const timer = setTimeout(
      () => finish({ reachable: false, latencyMs: null, error: 'Connection timed out.' }),
      timeoutMs
    )
    socket.once('connect', () =>
      finish({ reachable: true, latencyMs: Math.max(1, Date.now() - startedAt) })
    )
    socket.once('error', (error: NodeJS.ErrnoException) =>
      finish({ reachable: false, latencyMs: null, error: error.code || error.message })
    )
  })
}

async function detectLocalProxyCandidate(): Promise<{
  candidate: ProxyProbeCandidate
  outcome: TcpProbeOutcome
} | null> {
  const results = await Promise.all(
    COMMON_LOCAL_PROXY_ENDPOINTS.map(async (endpoint) => ({
      endpoint,
      outcome: await probeTcpProxyEndpoint(endpoint, LOCAL_CANDIDATE_TIMEOUT_MS)
    }))
  )
  const hit = results.find((item) => item.outcome.reachable)
  return hit
    ? {
        candidate: { source: 'local', endpoint: hit.endpoint },
        outcome: hit.outcome
      }
    : null
}

async function detectAutoProxyCandidate(): Promise<{
  candidate: ProxyProbeCandidate
  preprobed?: TcpProbeOutcome
} | null> {
  const systemProxy = await detectSystemHttpProxy()
  if (systemProxy) {
    return { candidate: { source: 'system', endpoint: redactProxyUrl(systemProxy) } }
  }
  const envProxy = getProxyUrlFromEnvironment(process.env)
  if (envProxy.ok && envProxy.value) {
    return { candidate: { source: 'env', endpoint: redactProxyUrl(envProxy.value) } }
  }
  const local = await detectLocalProxyCandidate()
  if (local) {
    return { candidate: local.candidate, preprobed: local.outcome }
  }
  return null
}

export async function probeConfiguredProxy(input?: unknown): Promise<ProxyProbeResult> {
  const rawCandidate =
    input !== null && typeof input === 'object' && 'candidateUrl' in input
      ? input.candidateUrl
      : undefined

  if (typeof rawCandidate === 'string' && rawCandidate.trim()) {
    const parsed = parseManualProxyInput(rawCandidate)
    if (!parsed.ok) {
      return {
        source: 'manual',
        endpoint: null,
        reachable: false,
        latencyMs: null,
        detectedCandidate: null,
        error: parsed.message
      }
    }
    const outcome = await probeTcpProxyEndpoint(parsed.value)
    return {
      source: 'manual',
      endpoint: redactProxyUrl(parsed.value),
      reachable: outcome.reachable,
      latencyMs: outcome.latencyMs,
      detectedCandidate: null,
      ...(outcome.error ? { error: outcome.error } : {})
    }
  }

  const settings = readNetworkProxySettings()
  const configured = normalizeProxyUrl(settings?.httpProxyUrl)
  const detected = await detectAutoProxyCandidate()

  if (configured.ok && configured.value) {
    const outcome = await probeTcpProxyEndpoint(configured.value)
    return {
      source: 'manual',
      endpoint: redactProxyUrl(configured.value),
      reachable: outcome.reachable,
      latencyMs: outcome.latencyMs,
      detectedCandidate: detected?.candidate ?? null,
      ...(outcome.error ? { error: outcome.error } : {})
    }
  }

  if (detected) {
    const rawTarget =
      detected.candidate.source === 'env'
        ? (() => {
            const envProxy = getProxyUrlFromEnvironment(process.env)
            return envProxy.ok && envProxy.value ? envProxy.value : detected.candidate.endpoint
          })()
        : detected.candidate.endpoint
    const outcome = detected.preprobed ?? (await probeTcpProxyEndpoint(rawTarget))
    return {
      source: detected.candidate.source,
      endpoint: detected.candidate.endpoint,
      reachable: outcome.reachable,
      latencyMs: outcome.latencyMs,
      detectedCandidate: detected.candidate,
      ...(outcome.error ? { error: outcome.error } : {})
    }
  }

  return {
    source: 'none',
    endpoint: null,
    reachable: null,
    latencyMs: null,
    detectedCandidate: null
  }
}
