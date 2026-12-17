import { probeTcpProxyEndpoint } from './tcp-proxy-probe'
import {
  getProxyUrlFromEnvironment,
  parseManualProxyInput,
  PROXY_URL_FAILURE_COPY,
  redactProxyUrl,
  resolveConfiguredProxySnapshot,
  type ProxyProbeCandidate,
  type ProxyProbeResult
} from '../../../shared/network/network-proxy'
import { readNetworkProxySettings } from '../../browser/network/execution-routes/browser-network-proxy-settings-source'
import { detectSystemHttpProxy } from './system-proxy-probe'

const LOCAL_CANDIDATE_TIMEOUT_MS = 350
const COMMON_LOCAL_PROXY_ENDPOINTS = [
  'http://127.0.0.1:7890',
  'http://127.0.0.1:7897',
  'http://127.0.0.1:10808',
  'http://127.0.0.1:6152'
] as const

type TcpProbeOutcome = Awaited<ReturnType<typeof probeTcpProxyEndpoint>>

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
  const snapshot = resolveConfiguredProxySnapshot(settings)
  if (snapshot.status === 'invalid') {
    return {
      source: 'manual',
      endpoint: null,
      reachable: false,
      latencyMs: null,
      detectedCandidate: null,
      error: PROXY_URL_FAILURE_COPY.invalid
    }
  }
  if (snapshot.status === 'configured') {
    const [outcome, detected] = await Promise.all([
      probeTcpProxyEndpoint(snapshot.defaultUrl),
      detectAutoProxyCandidate()
    ])
    return {
      source: 'manual',
      endpoint: redactProxyUrl(snapshot.defaultUrl),
      ...outcome,
      detectedCandidate: detected?.candidate ?? null
    }
  }

  const detected = await detectAutoProxyCandidate()
  if (detected) {
    const outcome = detected.preprobed ?? (await probeTcpProxyEndpoint(detected.candidate.endpoint))
    return {
      ...detected.candidate,
      ...outcome,
      detectedCandidate: detected.candidate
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
