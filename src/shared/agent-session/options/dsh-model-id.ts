/**
 * DeepSeek Harness (`dsh --profile acp`) encodes model option values as JSON 2-tuples
 * (`["provider","model"]`), while CC Switch stores them as `provider/model`.
 */

export type DshModelRef = {
  readonly provider: string
  readonly model: string
}

/** Parse a `dsh` ACP JSON tuple model value such as `["kernex","deepseek-flash"]`. */
export function parseDshTupleModelId(value: string | null | undefined): DshModelRef | null {
  if (!value) {
    return null
  }
  const trimmed = value.trim()
  if (!trimmed.startsWith('[') || !trimmed.endsWith(']')) {
    return null
  }
  try {
    const parsed: unknown = JSON.parse(trimmed)
    if (
      Array.isArray(parsed) &&
      parsed.length === 2 &&
      typeof parsed[0] === 'string' &&
      typeof parsed[1] === 'string'
    ) {
      const provider = parsed[0].trim()
      const model = parsed[1].trim()
      if (provider.length > 0 && model.length > 0) {
        return { provider, model }
      }
    }
  } catch {
    return null
  }
  return null
}

/** Parse a CC Switch `dsh` slash model ID such as `kernex/deepseek-flash`. */
export function parseDshSlashModelId(value: string | null | undefined): DshModelRef | null {
  if (!value) {
    return null
  }
  const trimmed = value.trim()
  if (!trimmed || trimmed.startsWith('[')) {
    return null
  }
  const slash = trimmed.indexOf('/')
  if (slash <= 0 || slash !== trimmed.lastIndexOf('/') || slash === trimmed.length - 1) {
    return null
  }
  const provider = trimmed.slice(0, slash).trim()
  const model = trimmed.slice(slash + 1).trim()
  if (!provider || !model) {
    return null
  }
  return { provider, model }
}

/** Parse either `["provider","model"]` or `provider/model`. */
export function parseDshModelId(value: string | null | undefined): DshModelRef | null {
  return parseDshTupleModelId(value) ?? parseDshSlashModelId(value)
}

/** Encode a `{ provider, model }` pair into `dsh` ACP's JSON tuple string format. */
export function formatDshTupleModelId(provider: string, model: string): string {
  return JSON.stringify([provider, model])
}

/** Convert either `["provider","model"]` or `provider/model` into `["provider","model"]`. */
export function toDshTupleModelId(value: string | null | undefined): string | null {
  const ref = parseDshModelId(value)
  return ref ? formatDshTupleModelId(ref.provider, ref.model) : null
}

/** True when two model IDs are equal or refer to the same DSH `(provider, model)` pair. */
export function sameDshModelId(
  a: string | null | undefined,
  b: string | null | undefined
): boolean {
  if (!a || !b) {
    return a === b
  }
  if (a === b) {
    return true
  }
  const left = parseDshModelId(a)
  const right = parseDshModelId(b)
  return Boolean(left && right && left.provider === right.provider && left.model === right.model)
}

/**
 * Format a raw model ID for user-facing display without exposing `["provider","model"]` JSON.
 * When `stripProviderPrefix` is true (or `sourceName` matches the prefix), `provider/model`
 * also reduces to `model`.
 */
export function formatHumanReadableModelId(
  value: string,
  options?: { stripProviderPrefix?: boolean; sourceName?: string }
): string {
  const tuple = parseDshTupleModelId(value)
  if (tuple) {
    return tuple.model
  }
  const slash = parseDshSlashModelId(value)
  if (slash) {
    if (options?.stripProviderPrefix) {
      return slash.model
    }
    const source = options?.sourceName?.trim().toLowerCase()
    if (source && slash.provider.toLowerCase() === source) {
      return slash.model
    }
  }
  return value
}
