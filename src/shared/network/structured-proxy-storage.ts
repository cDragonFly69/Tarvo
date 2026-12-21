import {
  structuredProxyFailure,
  validateStructuredProxyConfigObject
} from './structured-proxy-config'
import type {
  StructuredProxyConfig,
  StructuredProxyValidationResult
} from './structured-proxy-types'

const STRUCTURED_PROXY_CONFIG_MAX_LENGTH = 8192

export function parseStructuredProxyConfig(value: unknown): StructuredProxyConfig | null {
  if (value === null || value === undefined) {
    return null
  }
  let parsed: unknown = value
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (trimmed.length > STRUCTURED_PROXY_CONFIG_MAX_LENGTH) {
      return null
    }
    if (!trimmed) {
      return null
    }
    try {
      parsed = JSON.parse(trimmed)
    } catch {
      return null
    }
  }
  const validated = validateStructuredProxyConfigObject(parsed)
  if (!validated.ok) {
    return null
  }
  if (JSON.stringify(validated.value).length > STRUCTURED_PROXY_CONFIG_MAX_LENGTH) {
    return null
  }
  return validated.value
}

export function serializeStructuredProxyConfig(config: StructuredProxyConfig): string {
  return JSON.stringify(config)
}

export function validateStructuredProxyConfigInput(
  value: unknown
): StructuredProxyValidationResult<StructuredProxyConfig | null> {
  if (value === null || value === undefined) {
    return { ok: true, value: null }
  }
  if (typeof value !== 'string') {
    return structuredProxyFailure('invalidConfig')
  }
  const trimmed = value.trim()
  if (!trimmed) {
    return { ok: true, value: null }
  }
  if (trimmed.length > STRUCTURED_PROXY_CONFIG_MAX_LENGTH) {
    return structuredProxyFailure('tooLong')
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(trimmed)
  } catch {
    return structuredProxyFailure('invalidConfig')
  }
  const validated = validateStructuredProxyConfigObject(parsed)
  if (!validated.ok) {
    return validated
  }
  if (JSON.stringify(validated.value).length > STRUCTURED_PROXY_CONFIG_MAX_LENGTH) {
    return structuredProxyFailure('tooLong')
  }
  return validated
}
