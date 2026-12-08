const FORBIDDEN_CUSTOM_HEADERS = new Set([
  'authorization',
  'connection',
  'content-length',
  'content-type',
  'host',
  'transfer-encoding',
  'x-api-key',
  'x-goog-api-key'
])

export function parseCcSwitchCustomHeaders(value: unknown): Record<string, string> | undefined {
  const raw = typeof value === 'string' ? value.trim() || undefined : undefined
  if (!raw || raw.length > 8192) {
    return undefined
  }
  const entries: [string, string][] = []
  if (raw.startsWith('{')) {
    try {
      const parsed: unknown = JSON.parse(raw)
      if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
        for (const [key, entry] of Object.entries(parsed)) {
          if (typeof entry === 'string') {
            entries.push([key.trim(), entry.trim()])
          }
        }
      }
    } catch {
      return undefined
    }
  } else {
    for (const part of raw.split(/[\r\n,]+/)) {
      const index = part.indexOf(':')
      if (index <= 0) {
        continue
      }
      entries.push([part.slice(0, index).trim(), part.slice(index + 1).trim()])
    }
  }
  const headers: Record<string, string> = {}
  for (const [name, headerValue] of entries) {
    if (
      !name ||
      !headerValue ||
      name.length > 128 ||
      headerValue.length > 2048 ||
      !/^[!#$%&'*+\-.^_`|~0-9a-zA-Z]+$/.test(name) ||
      /\p{Cc}/u.test(headerValue) ||
      FORBIDDEN_CUSTOM_HEADERS.has(name.toLowerCase())
    ) {
      continue
    }
    headers[name] = headerValue
  }
  return Object.keys(headers).length > 0 ? headers : undefined
}
