import { connect } from 'node:net'
import { normalizeHost } from './network-policy'

const DEFAULT_PROBE_TIMEOUT_MS = 5_000

type TcpProbeOutcome = {
  reachable: boolean
  latencyMs: number | null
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
