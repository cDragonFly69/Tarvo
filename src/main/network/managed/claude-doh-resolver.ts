import { isIPv4 } from 'node:net'
import type { Duplex } from 'node:stream'
import type { ClaudeLeakHealthCheckItem } from '../../../shared/network/managed-network'
import { nodeProxyFetch } from '../node-proxy-fetch'
import { localListenerHost, privateLanHost } from './network-policy'
import { connectNetworkTarget } from './network-transport'

const RETRYABLE_PROXY_DNS_CODES = new Set([
  'PROXY_HTTP_502',
  'PROXY_HTTP_504',
  'SOCKS_HOST_UNREACHABLE',
  'SOCKS_ADDRESS_UNSUPPORTED'
])

export function shouldRetryWithEncryptedDns(error: unknown): boolean {
  return (
    error instanceof Error && 'code' in error && RETRYABLE_PROXY_DNS_CODES.has(String(error.code))
  )
}

const PROVIDERS = [
  ['https://cloudflare-dns.com/dns-query', '1.1.1.1'],
  ['https://dns.google/resolve', '8.8.8.8']
] as const
const MAX_CACHE = 256
const MAX_TTL_SECONDS = 60
const QUERY_TIMEOUT_MS = 2000
type Answer = { address: string; expires: number }

function readAnswer(data: unknown): Answer | null {
  if (
    !data ||
    typeof data !== 'object' ||
    !('Status' in data) ||
    data.Status !== 0 ||
    !('Answer' in data) ||
    !Array.isArray(data.Answer)
  ) {
    return null
  }
  for (const answer of data.Answer) {
    const ip = answer?.data
    if (
      answer?.type !== 1 ||
      typeof ip !== 'string' ||
      !isIPv4(ip) ||
      localListenerHost(ip) ||
      privateLanHost(ip) ||
      Number(ip.split('.')[0]) >= 224 ||
      ip.startsWith('0.')
    ) {
      continue
    }
    const ttl = Number.isFinite(answer.TTL) ? Math.max(0, Math.min(answer.TTL, MAX_TTL_SECONDS)) : 0
    return { address: ip, expires: Date.now() + ttl * 1000 }
  }
  return null
}

export class ClaudeDohResolver {
  private readonly cache = new Map<string, Answer>()
  constructor(private readonly fetchQuery: typeof nodeProxyFetch = nodeProxyFetch) {}
  clear(): void {
    this.cache.clear()
  }

  async resolve(
    host: string,
    proxy: string,
    upstreamProxy?: string,
    signal?: AbortSignal
  ): Promise<string | null> {
    if (!proxy.trim()) {
      throw new Error('加密域名解析需要可用的代理。')
    }
    const key = JSON.stringify([proxy, upstreamProxy, host])
    const cached = this.cache.get(key)
    if (cached && cached.expires > Date.now()) {
      return cached.address
    }
    this.cache.delete(key)
    for (const [endpoint, ip] of PROVIDERS) {
      signal?.throwIfAborted()
      const url = new URL(endpoint)
      url.searchParams.set('name', host)
      url.searchParams.set('type', 'A')
      const timeout = AbortSignal.timeout(QUERY_TIMEOUT_MS)
      try {
        // Tunnel to the numeric address even when the proxy cannot resolve names. TLS still verifies the hostname.
        const response = await this.fetchQuery(
          url.href,
          {
            headers: { Accept: 'application/dns-json' },
            redirect: 'error',
            signal: signal ? AbortSignal.any([signal, timeout]) : timeout
          },
          {},
          {
            tunnel: (_, port, abort) =>
              connectNetworkTarget(ip, port, proxy, abort, { upstreamProxy })
          }
        )
        if (!response.ok) {
          continue
        }
        const answer = readAnswer(await response.json())
        if (!answer) {
          continue
        }
        if (answer.expires > Date.now()) {
          if (this.cache.size >= MAX_CACHE) {
            this.cache.delete(this.cache.keys().next().value!)
          }
          this.cache.set(key, answer)
        }
        return answer.address
      } catch {
        signal?.throwIfAborted()
      }
    }
    return null
  }
}

export const claudeDohResolver = new ClaudeDohResolver()

export async function connectWithEncryptedDnsFallback(input: {
  host: string
  port: number
  proxy?: string
  upstreamProxy?: string
  protectedClaude: boolean
  encryptedDnsEnabled: boolean
  isClaudeOrigin: boolean
  isBlocked: (address: string) => boolean
  isCancelled: () => boolean
  signal: AbortSignal
  dial: (target: string) => Promise<Duplex>
}): Promise<Duplex> {
  try {
    return await input.dial(input.host)
  } catch (error) {
    // Preserve domain-based proxy routing. Only retry an unresolved target through the same route.
    if (
      !input.protectedClaude ||
      !input.proxy ||
      !input.encryptedDnsEnabled ||
      !input.isClaudeOrigin ||
      !shouldRetryWithEncryptedDns(error)
    ) {
      throw error
    }
    const address = await claudeDohResolver.resolve(
      input.host,
      input.proxy,
      input.upstreamProxy,
      input.signal
    )
    if (!address || input.isCancelled() || input.isBlocked(address)) {
      throw error
    }
    return await input.dial(address)
  }
}

export async function checkEncryptedDns(
  proxy: string,
  upstreamProxy?: string
): Promise<ClaudeLeakHealthCheckItem> {
  const address = await claudeDohResolver.resolve('api.anthropic.com', proxy, upstreamProxy)
  return address
    ? {
        id: 'dns',
        status: 'ok',
        summary: '代理内加密域名解析正常',
        detail: 'Claude 域名可通过代理加密查询，无需本机查询。'
      }
    : {
        id: 'dns',
        status: 'warn',
        summary: '加密域名解析暂时不可用',
        detail: '请确认代理可以查询 Claude 域名。不会改用本机查询。'
      }
}
