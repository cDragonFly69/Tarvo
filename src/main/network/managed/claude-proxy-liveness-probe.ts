import { connect, isIP, type Socket } from 'node:net'
import { connect as tlsConnect } from 'node:tls'
import type {
  ClaudeProxyBlockReason,
  ManagedNetworkSettings,
  NetworkSource
} from '../../../shared/network/managed-network'
import { TavroShieldBlockedError } from '../../security/shield/shield-types'
import { isClaudeTraffic } from './claude-origin-host'
import { loopbackHost, normalizeHost, privateLanHost } from './network-policy'

export function isClaudeProxyProtectionEnabled(settings: ManagedNetworkSettings): boolean {
  return (
    settings.strictProxy ||
    settings.claudeProxy.mode === 'auto' ||
    settings.claudeProxy.mode === 'proxy'
  )
}

/** Everything a Claude process sends, and any request to Claude, whoever sends it: a `claude`
 *  typed in a shell uses the shell's own channel. */
export function isProtectedClaudeHost(
  settings: ManagedNetworkSettings,
  source: NetworkSource,
  host: string
): boolean {
  if (!isClaudeTraffic({ source, host })) {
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

// Some local mixed-port clients close OPTIONS without replying. CONNECT to loopback port zero
// tests the same HTTP protocol without a DNS lookup, a real destination or Claude credentials.
const LOCAL_CONNECT = 'CONNECT 127.0.0.1:0 HTTP/1.1\r\nHost: 127.0.0.1:0\r\n\r\n'
const HTTP_STATUS_PREFIX_BYTES = 'HTTP/1.1 200 '.length
const HTTP_OPTIONS = 'OPTIONS * HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n'

export async function probeProxyProtocolResponsive(
  proxyUrl: string,
  timeoutMs = DEFAULT_CLAUDE_PROXY_PROBE_TIMEOUT_MS
): Promise<ProxyLivenessResult> {
  let url: URL
  try {
    url = new URL(proxyUrl)
  } catch {
    return { responsive: false, error: 'INVALID_PROXY_URL' }
  }
  const host = normalizeHost(url.hostname)
  const port = Number(url.port || defaultPortForProtocol(url.protocol))
  if (!host || !Number.isInteger(port) || port < 1 || port > 65535) {
    return { responsive: false, error: 'INVALID_PROXY_ENDPOINT' }
  }
  const dialHost = loopbackHost(host) && !isIP(host) ? '127.0.0.1' : host
  const isSocks = ['socks:', 'socks5:', 'socks5h:'].includes(url.protocol)
  const isHttps = url.protocol === 'https:'
  if (!isSocks && !isHttps && url.protocol !== 'http:') {
    return { responsive: false, error: 'UNSUPPORTED_PROXY_PROTOCOL' }
  }
  const deadline = Date.now() + timeoutMs
  const attempt = (request: string): Promise<ProxyLivenessResult> =>
    new Promise((resolve) => {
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
      const timer = setTimeout(
        () => finish({ responsive: false, error: 'ETIMEDOUT' }),
        Math.max(0, deadline - Date.now())
      )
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
        socket.write(request)
      }

      socket.on('data', (chunk: Buffer) => {
        received = Buffer.concat([received, chunk.subarray(0, HTTP_STATUS_PREFIX_BYTES)])
        if (isSocks) {
          if (received.length >= 2) {
            finish(
              received[0] === 0x05 &&
                (received[1] === 0 || (received[1] === 2 && Boolean(url.username || url.password)))
                ? { responsive: true }
                : { responsive: false, error: 'INVALID_SOCKS5_REPLY' }
            )
          }
          return
        }
        if (received.length >= HTTP_STATUS_PREFIX_BYTES) {
          const prefix = received.subarray(0, HTTP_STATUS_PREFIX_BYTES).toString('latin1')
          const status = /^HTTP\/1\.[01] ([1-5]\d{2})[ \r]/.exec(prefix)?.[1]
          finish(
            status && (request !== LOCAL_CONNECT || status === '200')
              ? { responsive: true }
              : { responsive: false, error: 'INVALID_HTTP_PROXY_REPLY' }
          )
        }
      })

      socket.once(isHttps ? 'secureConnect' : 'connect', sendProbe)
    })
  const result = await attempt(HTTP_OPTIONS)
  if (
    url.protocol === 'http:' &&
    loopbackHost(host) &&
    result.error === 'CLOSED_BEFORE_REPLY' &&
    Date.now() < deadline
  ) {
    return attempt(LOCAL_CONNECT)
  }
  return result
}

/** Tavro could not reach or choose the proxy at all, whatever site was asked for. */
export function isProxyDialFault(error: unknown): boolean {
  const code =
    typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : ''
  return (
    error instanceof TavroShieldBlockedError ||
    ['ECONNREFUSED', 'EHOSTUNREACH', 'ENETUNREACH'].includes(code)
  )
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
