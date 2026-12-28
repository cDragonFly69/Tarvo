import { connect, isIP, type Socket } from 'node:net'
import { connect as tlsConnect } from 'node:tls'
import type {
  ClaudeProxyBlockReason,
  ManagedNetworkSettings,
  NetworkSource
} from '../../../shared/network/managed-network'
import { TavroShieldBlockedError } from '../../security/shield/shield-types'
import { loopbackHost, normalizeHost, privateLanHost } from './network-policy'

export function isClaudeProxyProtectionEnabled(settings: ManagedNetworkSettings): boolean {
  return (
    settings.strictProxy ||
    settings.claudeProxy.mode === 'auto' ||
    settings.claudeProxy.mode === 'proxy'
  )
}

export function isProtectedClaudeHost(
  settings: ManagedNetworkSettings,
  source: NetworkSource,
  host: string
): boolean {
  if (source !== 'claude' || loopbackHost(host)) {
    return false
  }
  if (settings.strictProxy || settings.claudeProxy.mode === 'proxy') {
    return true
  }
  return settings.claudeProxy.mode === 'auto' && !privateLanHost(host)
}

export const DEFAULT_CLAUDE_PROXY_PROBE_TIMEOUT_MS = 1_500

export type ProxyLivenessResult = {
  responsive: boolean
  error?: string
}

function defaultPortForProtocol(protocol: string): number {
  if (protocol === 'https:') {
    return 443
  }
  if (
    protocol === 'socks:' ||
    protocol === 'socks4:' ||
    protocol === 'socks5:' ||
    protocol === 'socks5h:'
  ) {
    return 1080
  }
  return 80
}

/**
 * Local-only protocol liveness check against the configured proxy endpoint.
 * Never resolves external hostnames and never sends external traffic:
 * - SOCKS5/SOCKS5h: sends greeting and requires a valid 0x05 method selection reply.
 * - HTTP/HTTPS: sends OPTIONS * and requires an HTTP/1.x status line from the proxy.
 */
export function probeProxyProtocolResponsive(
  proxyUrl: string,
  timeoutMs = DEFAULT_CLAUDE_PROXY_PROBE_TIMEOUT_MS
): Promise<ProxyLivenessResult> {
  let url: URL
  try {
    url = new URL(proxyUrl)
  } catch {
    return Promise.resolve({ responsive: false, error: 'INVALID_PROXY_URL' })
  }
  const host = normalizeHost(url.hostname)
  const port = Number(url.port || defaultPortForProtocol(url.protocol))
  if (!host || !Number.isInteger(port) || port < 1 || port > 65535) {
    return Promise.resolve({ responsive: false, error: 'INVALID_PROXY_ENDPOINT' })
  }
  const dialHost = loopbackHost(host) && !isIP(host) ? '127.0.0.1' : host
  const isSocks =
    url.protocol === 'socks:' || url.protocol === 'socks5:' || url.protocol === 'socks5h:'
  const isHttps = url.protocol === 'https:'
  if (!isSocks && !isHttps && url.protocol !== 'http:') {
    return Promise.resolve({ responsive: false, error: 'UNSUPPORTED_PROXY_PROTOCOL' })
  }

  return new Promise((resolve) => {
    const socket: Socket = isHttps
      ? tlsConnect({
          host: dialHost,
          port,
          servername: isIP(host) ? undefined : host,
          rejectUnauthorized: true
        })
      : connect({ host: dialHost, port })
    let settled = false
    let received = Buffer.alloc(0)
    const finish = (result: ProxyLivenessResult): void => {
      if (settled) {
        return
      }
      settled = true
      clearTimeout(timer)
      socket.destroy()
      resolve(result)
    }
    const timer = setTimeout(() => finish({ responsive: false, error: 'ETIMEDOUT' }), timeoutMs)
    timer.unref?.()

    socket.once('error', (error: NodeJS.ErrnoException) => {
      finish({ responsive: false, error: error.code || error.message })
    })
    socket.once('close', () => {
      finish({ responsive: false, error: 'CLOSED_BEFORE_REPLY' })
    })

    const sendProbe = (): void => {
      if (isSocks) {
        const hasAuth = Boolean(url.username || url.password)
        socket.write(
          hasAuth ? Buffer.from([0x05, 0x02, 0x00, 0x02]) : Buffer.from([0x05, 0x01, 0x00])
        )
        return
      }
      socket.write('OPTIONS * HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n')
    }

    socket.on('data', (chunk: Buffer) => {
      received = Buffer.concat([received, chunk])
      if (isSocks) {
        if (received.length >= 2) {
          finish(
            received[0] === 0x05
              ? { responsive: true }
              : { responsive: false, error: 'INVALID_SOCKS5_REPLY' }
          )
        }
        return
      }
      if (received.length >= 7) {
        const prefix = received.subarray(0, 7).toString('ascii')
        finish(
          prefix.startsWith('HTTP/1.')
            ? { responsive: true }
            : { responsive: false, error: 'INVALID_HTTP_PROXY_REPLY' }
        )
      }
    })

    socket.once(isHttps ? 'secureConnect' : 'connect', sendProbe)
  })
}

export function classifyProxyDialError(error: unknown): ClaudeProxyBlockReason | null {
  if (error instanceof TavroShieldBlockedError) {
    return error.code === 'SHIELD_NO_PROXY_CONFIGURED' ? 'proxy-missing' : 'proxy-unreachable'
  }
  const code =
    typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string'
      ? error.code
      : ''
  if (code === 'CLAUDE_PROXY_STALLED' || code === 'ETIMEDOUT') {
    return 'proxy-stalled'
  }
  if (
    code === 'ECONNREFUSED' ||
    code === 'EHOSTUNREACH' ||
    code === 'ENETUNREACH' ||
    code === 'ECONNRESET' ||
    code === 'EPIPE' ||
    code === 'ENOTFOUND'
  ) {
    return 'proxy-unreachable'
  }
  if (/^PROXY_HTTP_5\d\d$/.test(code)) {
    return 'proxy-stalled'
  }
  const message = error instanceof Error ? error.message : ''
  if (/SOCKS5 proxy/i.test(message)) {
    return 'proxy-unreachable'
  }
  return null
}

/** One-shot timer that fires only if upstream returns 0 bytes after client starts a request. */
export function createFirstByteStallTimer(
  getTimeoutMs: () => number | undefined,
  hasFirstResponse: () => boolean,
  onStall: (error: Error & { code: string }) => void
): { arm: () => void; clear: () => void } {
  let timer: ReturnType<typeof setTimeout> | null = null
  const clear = (): void => {
    if (timer) {
      clearTimeout(timer)
      timer = null
    }
  }
  const arm = (): void => {
    if (timer || hasFirstResponse()) {
      return
    }
    const timeoutMs = getTimeoutMs()
    if (!timeoutMs || timeoutMs <= 0) {
      return
    }
    timer = setTimeout(() => {
      timer = null
      if (hasFirstResponse()) {
        return
      }
      onStall(
        Object.assign(new Error('Upstream proxy stalled without response.'), {
          code: 'CLAUDE_PROXY_STALLED'
        })
      )
    }, timeoutMs)
    timer.unref?.()
  }
  return { arm, clear }
}

/** First-byte watchdog for plain HTTP forwarding that probes local proxy health before tripping. */
export function createVerifiedHttpFirstByteTimer(input: {
  getTimeoutMs: () => number | undefined
  hasFirstResponse: () => boolean
  isEnded: () => boolean
  verifyProxyResponsive?: () => Promise<boolean>
  onConfirmedStall: (error: Error & { code: string }) => void
}): { arm: () => void; clear: () => void } {
  return createFirstByteStallTimer(input.getTimeoutMs, input.hasFirstResponse, (stallError) => {
    void (async () => {
      const responsive = input.verifyProxyResponsive
        ? await input.verifyProxyResponsive().catch(() => false)
        : false
      if (responsive || input.hasFirstResponse() || input.isEnded()) {
        return
      }
      input.onConfirmedStall(stallError)
    })()
  })
}
