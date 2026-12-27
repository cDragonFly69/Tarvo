export type DirectPublicConnection = {
  pid: number
  command: string
  remoteHost: string
  remotePort: number
}

export type ActiveClaudeSessionInfo = {
  sessionId: string
  accountId: string
  authKind: 'subscription' | 'api-key' | 'unknown'
  exitIp: string | null
}

export type SameIpConcurrencyFinding = {
  exitIp: string
  accountCount: number
}

function parseIpv4Octets(host: string): [number, number, number, number] | null {
  const parts = host.split('.')
  if (parts.length !== 4) {
    return null
  }
  const nums: number[] = []
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) {
      return null
    }
    const value = Number(part)
    if (value < 0 || value > 255) {
      return null
    }
    nums.push(value)
  }
  return [nums[0], nums[1], nums[2], nums[3]]
}

/** Returns true for loopback (`127.0.0.1`, `::1`), link-local, or private LAN addresses. */
export function isPrivateOrLoopbackIp(rawHost: string): boolean {
  const host = rawHost
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
  if (!host || host === 'localhost') {
    return true
  }
  if (host === '::1' || host === '::' || host === '0:0:0:0:0:0:0:1') {
    return true
  }
  if (host.startsWith('::ffff:')) {
    return isPrivateOrLoopbackIp(host.slice('::ffff:'.length))
  }
  if (
    host.startsWith('fc') ||
    host.startsWith('fd') ||
    host.startsWith('fe8') ||
    host.startsWith('fe9') ||
    host.startsWith('fea') ||
    host.startsWith('feb')
  ) {
    return true
  }
  const octets = parseIpv4Octets(host)
  if (!octets) {
    return false
  }
  const [a, b] = octets
  if (a === 0 || a === 127 || a === 10) {
    return true
  }
  if (a === 172 && b >= 16 && b <= 31) {
    return true
  }
  if (a === 192 && b === 168) {
    return true
  }
  if (a === 169 && b === 254) {
    return true
  }
  // Virtual proxy TUN fake-IP range (RFC 2544 benchmark range used by Clash/Mihomo/Surge TUN)
  if (a === 198 && (b === 18 || b === 19)) {
    return true
  }
  return false
}

function parseEndpoint(endpoint: string): { host: string; port: number } | null {
  const trimmed = endpoint.trim()
  if (trimmed.startsWith('[')) {
    const closeIdx = trimmed.indexOf(']:')
    if (closeIdx <= 1) {
      return null
    }
    const host = trimmed.slice(1, closeIdx)
    const port = Number(trimmed.slice(closeIdx + 2))
    return Number.isInteger(port) && port > 0 ? { host, port } : null
  }
  const colonIdx = trimmed.lastIndexOf(':')
  if (colonIdx <= 0) {
    return null
  }
  const host = trimmed.slice(0, colonIdx)
  const port = Number(trimmed.slice(colonIdx + 1))
  return Number.isInteger(port) && port > 0 ? { host, port } : null
}

/**
 * Parses `lsof -nP -c claude -iTCP -sTCP:ESTABLISHED` output and returns established TCP
 * connections from `claude` processes directly targeting public (non-loopback, non-LAN) IPs.
 */
export function parseLsofDirectPublicConnections(stdout: string): DirectPublicConnection[] {
  const findings: DirectPublicConnection[] = []
  const lines = stdout.split(/\r?\n/)
  for (const rawLine of lines) {
    const line = rawLine.trim()
    if (!line || line.startsWith('COMMAND ') || !line.includes('(ESTABLISHED)')) {
      continue
    }
    const tokens = line.split(/\s+/)
    if (tokens.length < 9) {
      continue
    }
    const command = tokens[0]
    if (!command.toLowerCase().startsWith('claude')) {
      continue
    }
    const pid = Number(tokens[1])
    if (!Number.isInteger(pid) || pid <= 0) {
      continue
    }
    const arrowToken = tokens.find((token) => token.includes('->'))
    if (!arrowToken) {
      continue
    }
    const parsed = parseEndpoint(arrowToken.slice(arrowToken.indexOf('->') + 2))
    if (!parsed || isPrivateOrLoopbackIp(parsed.host)) {
      continue
    }
    findings.push({ pid, command, remoteHost: parsed.host, remotePort: parsed.port })
  }
  return findings
}

/**
 * Detects when >= 2 distinct non-API-key Claude subscription accounts are concurrently active
 * behind the same exit IP.
 */
export function detectSameIpMultiAccountConcurrency(
  sessions: readonly ActiveClaudeSessionInfo[]
): SameIpConcurrencyFinding | null {
  const accountsByIp = new Map<string, Set<string>>()
  for (const session of sessions) {
    if (session.authKind === 'api-key') {
      continue
    }
    const exitIp = session.exitIp?.trim()
    const accountId = session.accountId.trim()
    if (!exitIp || !accountId) {
      continue
    }
    let accounts = accountsByIp.get(exitIp)
    if (!accounts) {
      accounts = new Set<string>()
      accountsByIp.set(exitIp, accounts)
    }
    accounts.add(accountId)
  }

  let worst: SameIpConcurrencyFinding | null = null
  for (const [exitIp, accounts] of accountsByIp) {
    if (accounts.size >= 2 && (!worst || accounts.size > worst.accountCount)) {
      worst = { exitIp, accountCount: accounts.size }
    }
  }
  return worst
}
