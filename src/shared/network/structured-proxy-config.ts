import {
  STRUCTURED_PROXY_FAILURE_COPY,
  STRUCTURED_PROXY_OVERRIDE_SCHEMES,
  STRUCTURED_PROXY_PROTOCOLS,
  type StructuredProxyConfig,
  type StructuredProxyFailureCode,
  type StructuredProxyOverride,
  type StructuredProxyOverrideScheme,
  type StructuredProxyProtocol,
  type StructuredProxyServer,
  type StructuredProxyValidationResult
} from './structured-proxy-types'

const STRUCTURED_PROXY_HOST_MAX_LENGTH = 255
const STRUCTURED_PROXY_USERNAME_MAX_LENGTH = 256
const STRUCTURED_PROXY_PASSWORD_MAX_LENGTH = 512
function hasControlOrWhitespaceCharacter(value: string): boolean {
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0
    if (code <= 0x20 || (code >= 0x7f && code <= 0x9f)) {
      return true
    }
  }
  return false
}

function hasControlCharacter(value: string): boolean {
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) {
      return true
    }
  }
  return false
}
const HOSTNAME_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?$/
const IPV6_PATTERN = /^[0-9A-Fa-f:.]+$/

export function structuredProxyFailure(code: StructuredProxyFailureCode): {
  ok: false
  code: StructuredProxyFailureCode
  message: string
} {
  return { ok: false, code, message: STRUCTURED_PROXY_FAILURE_COPY[code] }
}

export function normalizeStructuredProxyProtocol(value: unknown): StructuredProxyProtocol | null {
  if (typeof value !== 'string') {
    return null
  }
  const normalized = value.trim().toLowerCase()
  return (STRUCTURED_PROXY_PROTOCOLS as readonly string[]).includes(normalized)
    ? (normalized as StructuredProxyProtocol)
    : null
}

function isValidIpv6Host(host: string): boolean {
  if (!host.includes(':') || !IPV6_PATTERN.test(host)) {
    return false
  }
  try {
    const parsed = new URL(`http://[${host}]/`)
    return parsed.hostname.startsWith('[')
  } catch {
    return false
  }
}

export function normalizeStructuredProxyHost(
  value: unknown
): StructuredProxyValidationResult<string> {
  if (typeof value !== 'string') {
    return structuredProxyFailure('missingHost')
  }
  const trimmed = value.trim()
  if (!trimmed) {
    return structuredProxyFailure('missingHost')
  }
  if (trimmed.length > STRUCTURED_PROXY_HOST_MAX_LENGTH) {
    return structuredProxyFailure('invalidHost')
  }
  const unbracketed =
    trimmed.startsWith('[') && trimmed.endsWith(']') ? trimmed.slice(1, -1) : trimmed
  if (!unbracketed || hasControlOrWhitespaceCharacter(unbracketed)) {
    return structuredProxyFailure('invalidHost')
  }
  if (unbracketed.includes(':')) {
    return isValidIpv6Host(unbracketed)
      ? { ok: true, value: unbracketed.toLowerCase() }
      : structuredProxyFailure('invalidHost')
  }
  if (!HOSTNAME_PATTERN.test(unbracketed)) {
    return structuredProxyFailure('invalidHost')
  }
  return { ok: true, value: unbracketed.toLowerCase() }
}

export function parseStructuredProxyPort(value: unknown): StructuredProxyValidationResult<number> {
  let port: number
  if (typeof value === 'number') {
    port = value
  } else if (typeof value === 'string') {
    const trimmed = value.trim()
    if (!/^\d{1,5}$/.test(trimmed)) {
      return structuredProxyFailure('invalidPort')
    }
    port = Number(trimmed)
  } else {
    return structuredProxyFailure('invalidPort')
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return structuredProxyFailure('invalidPort')
  }
  return { ok: true, value: port }
}

function normalizeStructuredProxyCredential(
  username: unknown,
  password: unknown
): StructuredProxyValidationResult<{ username: string; password: string }> {
  if (username !== undefined && typeof username !== 'string') {
    return structuredProxyFailure('invalidCredentials')
  }
  if (password !== undefined && typeof password !== 'string') {
    return structuredProxyFailure('invalidCredentials')
  }
  const normalizedUsername = username ?? ''
  const normalizedPassword = password ?? ''
  if (
    normalizedUsername.length > STRUCTURED_PROXY_USERNAME_MAX_LENGTH ||
    normalizedPassword.length > STRUCTURED_PROXY_PASSWORD_MAX_LENGTH ||
    hasControlCharacter(normalizedUsername) ||
    hasControlCharacter(normalizedPassword)
  ) {
    return structuredProxyFailure('invalidCredentials')
  }
  return { ok: true, value: { username: normalizedUsername, password: normalizedPassword } }
}

export function normalizeStructuredProxyServer(
  input: unknown
): StructuredProxyValidationResult<StructuredProxyServer> {
  if (input === null || typeof input !== 'object') {
    return structuredProxyFailure('invalidConfig')
  }
  const candidate = input as Record<string, unknown>
  const protocol = normalizeStructuredProxyProtocol(candidate.protocol)
  if (!protocol) {
    return structuredProxyFailure('unsupportedProtocol')
  }
  const host = normalizeStructuredProxyHost(candidate.host)
  if (!host.ok) {
    return host
  }
  const port = parseStructuredProxyPort(candidate.port)
  if (!port.ok) {
    return port
  }
  const credentials = normalizeStructuredProxyCredential(candidate.username, candidate.password)
  if (!credentials.ok) {
    return credentials
  }
  return {
    ok: true,
    value: {
      protocol,
      host: host.value,
      port: port.value,
      username: credentials.value.username,
      password: credentials.value.password
    }
  }
}

export function normalizeStructuredProxyOverride(
  input: unknown
): StructuredProxyValidationResult<StructuredProxyOverride> {
  if (input === null || typeof input !== 'object') {
    return structuredProxyFailure('invalidConfig')
  }
  const candidate = input as Record<string, unknown>
  const protocol = normalizeStructuredProxyProtocol(candidate.protocol)
  if (!protocol) {
    return structuredProxyFailure('unsupportedProtocol')
  }
  const host = normalizeStructuredProxyHost(candidate.host)
  if (!host.ok) {
    return host
  }
  const port = parseStructuredProxyPort(candidate.port)
  if (!port.ok) {
    return port
  }
  return { ok: true, value: { protocol, host: host.value, port: port.value } }
}

export function validateStructuredProxyConfigObject(
  input: unknown
): StructuredProxyValidationResult<StructuredProxyConfig> {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    return structuredProxyFailure('invalidConfig')
  }
  const candidate = input as Record<string, unknown>
  if (candidate.version !== 1 || typeof candidate.proxyDnsViaSocks !== 'boolean') {
    return structuredProxyFailure('invalidConfig')
  }
  const defaultServer = normalizeStructuredProxyServer(candidate.defaultServer)
  if (!defaultServer.ok) {
    return defaultServer
  }
  const nodes: NonNullable<StructuredProxyConfig['nodes']> = []
  if (candidate.nodes !== undefined) {
    if (!Array.isArray(candidate.nodes)) {
      return structuredProxyFailure('invalidConfig')
    }
    for (const raw of candidate.nodes) {
      const server = normalizeStructuredProxyServer(raw)
      const id: unknown = raw?.id
      if (
        !server.ok ||
        typeof id !== 'string' ||
        !/^[\w.-]{1,128}$/.test(id) ||
        nodes.some((node) => node.id === id)
      ) {
        return structuredProxyFailure('invalidConfig')
      }
      nodes.push({ id, ...server.value })
    }
  }
  const rawOverrides = candidate.overrides
  const overrides: Partial<Record<StructuredProxyOverrideScheme, StructuredProxyOverride>> = {}
  if (rawOverrides !== undefined) {
    if (rawOverrides === null || typeof rawOverrides !== 'object' || Array.isArray(rawOverrides)) {
      return structuredProxyFailure('invalidConfig')
    }
    for (const scheme of STRUCTURED_PROXY_OVERRIDE_SCHEMES) {
      const rawOverride = (rawOverrides as Record<string, unknown>)[scheme]
      if (rawOverride === undefined || rawOverride === null) {
        continue
      }
      const override = normalizeStructuredProxyOverride(rawOverride)
      if (!override.ok) {
        return override
      }
      overrides[scheme] = override.value
    }
  }
  return {
    ok: true,
    value: {
      version: 1,
      defaultServer: defaultServer.value,
      ...(candidate.nodes === undefined ? {} : { nodes }),
      overrides,
      proxyDnsViaSocks: candidate.proxyDnsViaSocks
    }
  }
}
