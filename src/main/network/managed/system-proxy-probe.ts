import { runProcess } from '@tavro/process-host'
import { connect } from 'node:net'
import { normalizeHost } from './network-policy'

const PROBE_TIMEOUT_MS = 2_000
const CMD_TIMEOUT_MS = 3_000

function parseScutilProxyOutput(stdout: string): string | null {
  const fields: Record<string, string> = {}
  for (const line of stdout.split(/\r?\n/)) {
    const match = /^\s*([A-Za-z0-9_]+)\s*:\s*(\S+)/.exec(line)
    if (match?.[1] && match[2]) {
      fields[match[1]] = match[2]
    }
  }
  const candidates: [string, string, string][] = [
    ['HTTPSEnable', 'HTTPSProxy', 'HTTPSPort'],
    ['HTTPEnable', 'HTTPProxy', 'HTTPPort']
  ]
  for (const [enableKey, hostKey, portKey] of candidates) {
    if (fields[enableKey] !== '1') {
      continue
    }
    const host = fields[hostKey]
    const port = Number(fields[portKey])
    if (!host || !Number.isInteger(port) || port < 1 || port > 65535) {
      continue
    }
    const cleanHost = normalizeHost(host)
    return `http://${cleanHost.includes(':') ? `[${cleanHost}]` : cleanHost}:${port}`
  }
  return null
}

function parseEnvHttpProxy(): string | null {
  for (const key of ['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy']) {
    const raw = process.env[key]?.trim()
    if (!raw) {
      continue
    }
    try {
      const url = new URL(raw)
      if ((url.protocol === 'http:' || url.protocol === 'https:') && url.hostname) {
        return url.origin
      }
    } catch {
      continue
    }
  }
  return null
}

export async function detectSystemHttpProxy(): Promise<string | null> {
  if (process.platform === 'darwin') {
    try {
      const result = await runProcess({
        program: '/usr/sbin/scutil',
        args: ['--proxy'],
        timeoutMs: CMD_TIMEOUT_MS,
        maxOutputBytes: 1024 * 1024,
        killOnOutputLimit: true
      })
      if (result.code !== 0 || result.timedOut || result.outputTruncated) {
        throw new Error('System proxy query failed.')
      }
      const detected = parseScutilProxyOutput(result.stdout)
      if (detected) {
        return detected
      }
    } catch {
      // Fall through to environment variable detection.
    }
  }
  return parseEnvHttpProxy()
}

export function checkTcpReachable(proxyUrl: string): Promise<boolean> {
  let url: URL
  try {
    url = new URL(proxyUrl)
  } catch {
    return Promise.resolve(false)
  }
  const host = normalizeHost(url.hostname)
  const port = Number(url.port || (url.protocol === 'https:' ? 443 : 80))
  return new Promise((resolve) => {
    const socket = connect({ host, port })
    const finish = (ok: boolean) => {
      clearTimeout(timer)
      socket.destroy()
      resolve(ok)
    }
    const timer = setTimeout(() => finish(false), PROBE_TIMEOUT_MS)
    socket.once('connect', () => finish(true))
    socket.once('error', () => finish(false))
  })
}

export async function resolveClaudeAutoProxy(input: {
  manualUrl: string
  cachedUrl: string | null
  ownsEndpoint: (url: string) => boolean
}): Promise<{
  url: string | null
  source: 'manual' | 'system' | 'cached' | 'none'
  nextCached: string | null
}> {
  const manual = input.manualUrl.trim()
  if (manual) {
    return { url: manual, source: 'manual', nextCached: input.cachedUrl }
  }
  const detected = await detectSystemHttpProxy()
  if (detected && !input.ownsEndpoint(detected)) {
    return { url: detected, source: 'system', nextCached: detected }
  }
  if (input.cachedUrl) {
    return { url: input.cachedUrl, source: 'cached', nextCached: input.cachedUrl }
  }
  return { url: null, source: 'none', nextCached: null }
}
