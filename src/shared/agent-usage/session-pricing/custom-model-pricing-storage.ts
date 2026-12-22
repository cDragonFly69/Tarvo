import { normalizeModelPricingKey, type ModelTokenPricing } from './default-model-pricing'

export const CUSTOM_MODEL_PRICING_STORAGE_KEY = 'tavro.session-usage.custom-model-pricing.v1'

export type CustomModelPricingMap = Readonly<Record<string, ModelTokenPricing>>

const EMPTY_PRICING_MAP: CustomModelPricingMap = Object.freeze({})

const listeners = new Set<() => void>()
let cachedRaw: string | null | undefined
let cachedSnapshot: CustomModelPricingMap = EMPTY_PRICING_MAP
let storageListenerAttached = false

function isValidRate(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

/**
 * Validates and sanitizes a model pricing object. Returns null if any field is invalid.
 */
export function sanitizeModelTokenPricing(value: unknown): ModelTokenPricing | null {
  if (!value || typeof value !== 'object') {
    return null
  }
  const record = value as Record<string, unknown>
  if (
    !isValidRate(record.input) ||
    !isValidRate(record.cachedInput) ||
    !isValidRate(record.output)
  ) {
    return null
  }
  return {
    input: record.input,
    cachedInput: record.cachedInput,
    output: record.output
  }
}

function getStorage(): Storage | null {
  try {
    if (globalThis.localStorage === undefined) {
      return null
    }
    return globalThis.localStorage
  } catch {
    return null
  }
}

function parseCustomPricingJson(raw: string | null): CustomModelPricingMap {
  if (!raw) {
    return EMPTY_PRICING_MAP
  }
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return EMPTY_PRICING_MAP
    }
    const sanitized: Record<string, ModelTokenPricing> = {}
    let hasEntries = false
    for (const [rawKey, rawValue] of Object.entries(parsed as Record<string, unknown>)) {
      const key = normalizeModelPricingKey(rawKey)
      const pricing = sanitizeModelTokenPricing(rawValue)
      if (key && pricing) {
        sanitized[key] = pricing
        hasEntries = true
      }
    }
    return hasEntries ? Object.freeze(sanitized) : EMPTY_PRICING_MAP
  } catch {
    return EMPTY_PRICING_MAP
  }
}

function notifyListeners(): void {
  for (const listener of listeners) {
    listener()
  }
}

function ensureStorageListener(): void {
  if (
    storageListenerAttached ||
    typeof window === 'undefined' ||
    typeof window.addEventListener !== 'function'
  ) {
    return
  }
  storageListenerAttached = true
  window.addEventListener('storage', (event: StorageEvent) => {
    if (event.key === CUSTOM_MODEL_PRICING_STORAGE_KEY || event.key === null) {
      cachedRaw = undefined
      notifyListeners()
    }
  })
}

/**
 * Returns a referentially stable snapshot of custom model pricing overrides.
 * Safe for use with React's `useSyncExternalStore`.
 */
export function readCustomModelPricing(): CustomModelPricingMap {
  const storage = getStorage()
  if (!storage) {
    return cachedSnapshot
  }
  let raw: string | null = null
  try {
    raw = storage.getItem(CUSTOM_MODEL_PRICING_STORAGE_KEY)
  } catch {
    return cachedSnapshot
  }
  if (raw === cachedRaw) {
    return cachedSnapshot
  }
  cachedRaw = raw
  cachedSnapshot = parseCustomPricingJson(raw)
  return cachedSnapshot
}

function writeCustomModelPricing(
  nextMap: Record<string, ModelTokenPricing>
): CustomModelPricingMap {
  const keys = Object.keys(nextMap).sort()
  if (keys.length === 0) {
    return resetCustomModelPricing()
  }
  const ordered: Record<string, ModelTokenPricing> = {}
  for (const key of keys) {
    ordered[key] = nextMap[key]
  }
  const frozen = Object.freeze(ordered)
  const serialized = JSON.stringify(frozen)
  const storage = getStorage()
  if (storage) {
    try {
      storage.setItem(CUSTOM_MODEL_PRICING_STORAGE_KEY, serialized)
    } catch {
      // Keep in-memory snapshot updated even if storage quota/access fails.
    }
  }
  cachedRaw = serialized
  cachedSnapshot = frozen
  notifyListeners()
  return frozen
}

export function upsertCustomModelPricing(
  model: string,
  pricing: ModelTokenPricing
): CustomModelPricingMap {
  const key = normalizeModelPricingKey(model)
  if (!key) {
    throw new Error('Model name is required')
  }
  const sanitized = sanitizeModelTokenPricing(pricing)
  if (!sanitized) {
    throw new Error('Pricing values must be non-negative finite numbers')
  }
  const current = readCustomModelPricing()
  return writeCustomModelPricing({
    ...current,
    [key]: sanitized
  })
}

export function removeCustomModelPricing(model: string): CustomModelPricingMap {
  const key = normalizeModelPricingKey(model)
  const current = readCustomModelPricing()
  if (!key || !(key in current)) {
    return current
  }
  const next = { ...current }
  delete next[key]
  return writeCustomModelPricing(next)
}

export function resetCustomModelPricing(): CustomModelPricingMap {
  const storage = getStorage()
  if (storage) {
    try {
      storage.removeItem(CUSTOM_MODEL_PRICING_STORAGE_KEY)
    } catch {
      // Ignore storage errors in restricted environments.
    }
  }
  cachedRaw = null
  cachedSnapshot = EMPTY_PRICING_MAP
  notifyListeners()
  return EMPTY_PRICING_MAP
}

export function subscribeCustomModelPricing(listener: () => void): () => void {
  ensureStorageListener()
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function getEmptyCustomModelPricingSnapshot(): CustomModelPricingMap {
  return EMPTY_PRICING_MAP
}
