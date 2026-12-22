/**
 * USD per 1M tokens for a model's input, cached input read, and output tokens.
 */
export type ModelTokenPricing = {
  input: number
  cachedInput: number
  output: number
}

export type ResolvedModelPricing = {
  pricing: ModelTokenPricing
  source: 'custom' | 'default'
  matchedKey: string
}

export type DefaultModelPricingEntry = {
  id: string
  pricing: ModelTokenPricing
}

/**
 * Built-in reference pricing table (USD / 1M tokens) covering Claude, GPT, Codex,
 * Gemini, and DeepSeek model families. Kept self-contained in shared/ for renderer + tests.
 */
const DEFAULT_MODEL_PRICING_LIST: readonly DefaultModelPricingEntry[] = [
  // Claude
  { id: 'claude-opus-4-6', pricing: { input: 5, cachedInput: 0.5, output: 25 } },
  { id: 'claude-opus-4-5', pricing: { input: 5, cachedInput: 0.5, output: 25 } },
  { id: 'claude-opus-4-1', pricing: { input: 15, cachedInput: 1.5, output: 75 } },
  { id: 'claude-opus-4', pricing: { input: 15, cachedInput: 1.5, output: 75 } },
  { id: 'claude-sonnet-4-6', pricing: { input: 3, cachedInput: 0.3, output: 15 } },
  { id: 'claude-sonnet-4-5', pricing: { input: 3, cachedInput: 0.3, output: 15 } },
  { id: 'claude-sonnet-4', pricing: { input: 3, cachedInput: 0.3, output: 15 } },
  { id: 'claude-3-7-sonnet', pricing: { input: 3, cachedInput: 0.3, output: 15 } },
  { id: 'claude-3-5-sonnet', pricing: { input: 3, cachedInput: 0.3, output: 15 } },
  { id: 'claude-haiku-4-5', pricing: { input: 1, cachedInput: 0.1, output: 5 } },
  { id: 'claude-3-5-haiku', pricing: { input: 0.8, cachedInput: 0.08, output: 4 } },
  { id: 'claude-opus-5', pricing: { input: 5, cachedInput: 0.5, output: 25 } },
  { id: 'claude-sonnet-5', pricing: { input: 2, cachedInput: 0.2, output: 10 } },

  // OpenAI GPT / Codex
  { id: 'gpt-5.4-pro', pricing: { input: 30, cachedInput: 30, output: 180 } },
  { id: 'gpt-5.4-mini', pricing: { input: 0.75, cachedInput: 0.075, output: 4.5 } },
  { id: 'gpt-5.4-nano', pricing: { input: 0.2, cachedInput: 0.02, output: 1.25 } },
  { id: 'gpt-5.4', pricing: { input: 2.5, cachedInput: 0.25, output: 15 } },
  { id: 'gpt-5.3-codex-spark', pricing: { input: 1.75, cachedInput: 0.175, output: 14 } },
  { id: 'gpt-5.3-codex', pricing: { input: 1.75, cachedInput: 0.175, output: 14 } },
  { id: 'gpt-5.3', pricing: { input: 1.75, cachedInput: 0.175, output: 14 } },
  { id: 'gpt-5.2-codex', pricing: { input: 1.75, cachedInput: 0.175, output: 14 } },
  { id: 'gpt-5.2-pro', pricing: { input: 21, cachedInput: 21, output: 168 } },
  { id: 'gpt-5.2', pricing: { input: 1.75, cachedInput: 0.175, output: 14 } },
  { id: 'gpt-5.1-codex-max', pricing: { input: 1.25, cachedInput: 0.125, output: 10 } },
  { id: 'gpt-5.1-codex', pricing: { input: 1.25, cachedInput: 0.125, output: 10 } },
  { id: 'gpt-5.1', pricing: { input: 1.25, cachedInput: 0.125, output: 10 } },
  { id: 'gpt-5-codex', pricing: { input: 1.25, cachedInput: 0.125, output: 10 } },
  { id: 'gpt-5-mini', pricing: { input: 0.25, cachedInput: 0.025, output: 2 } },
  { id: 'gpt-5-nano', pricing: { input: 0.05, cachedInput: 0.005, output: 0.4 } },
  { id: 'gpt-5', pricing: { input: 1.25, cachedInput: 0.125, output: 10 } },
  { id: 'gpt-4.1-mini', pricing: { input: 0.4, cachedInput: 0.1, output: 1.6 } },
  { id: 'gpt-4.1-nano', pricing: { input: 0.1, cachedInput: 0.025, output: 0.4 } },
  { id: 'gpt-4.1', pricing: { input: 2, cachedInput: 0.5, output: 8 } },
  { id: 'gpt-4o-mini', pricing: { input: 0.15, cachedInput: 0.075, output: 0.6 } },
  { id: 'gpt-4o', pricing: { input: 2.5, cachedInput: 1.25, output: 10 } },
  { id: 'o4-mini', pricing: { input: 1.1, cachedInput: 0.275, output: 4.4 } },
  { id: 'o3-mini', pricing: { input: 1.1, cachedInput: 0.55, output: 4.4 } },
  { id: 'o3', pricing: { input: 2, cachedInput: 0.5, output: 8 } },

  // Gemini
  { id: 'gemini-3.1-flash-lite', pricing: { input: 0.25, cachedInput: 0.025, output: 1.5 } },
  { id: 'gemini-3.1-pro', pricing: { input: 2, cachedInput: 0.2, output: 12 } },
  { id: 'gemini-3-flash-preview', pricing: { input: 0.5, cachedInput: 0.05, output: 3 } },
  { id: 'gemini-3-flash', pricing: { input: 0.5, cachedInput: 0.05, output: 3 } },
  { id: 'gemini-2.5-flash-lite', pricing: { input: 0.1, cachedInput: 0.025, output: 0.4 } },
  { id: 'gemini-2.5-flash', pricing: { input: 0.3, cachedInput: 0.075, output: 2.5 } },
  { id: 'gemini-2.5-pro', pricing: { input: 1.25, cachedInput: 0.3125, output: 10 } },

  // DeepSeek
  { id: 'deepseek-reasoner', pricing: { input: 0.55, cachedInput: 0.14, output: 2.19 } },
  { id: 'deepseek-r1', pricing: { input: 0.55, cachedInput: 0.14, output: 2.19 } },
  { id: 'deepseek-chat', pricing: { input: 0.27, cachedInput: 0.07, output: 1.1 } },
  { id: 'deepseek-v3', pricing: { input: 0.27, cachedInput: 0.07, output: 1.1 } }
]

const DEFAULT_MODEL_PRICING_MAP: ReadonlyMap<string, ModelTokenPricing> = new Map(
  DEFAULT_MODEL_PRICING_LIST.map((entry) => [entry.id, entry.pricing])
)

// Longer keys first so prefix matching picks the most specific variant (e.g. gpt-5.4-mini before gpt-5.4).
const PREFIX_SORTED_DEFAULT_IDS = [...DEFAULT_MODEL_PRICING_LIST]
  .map((entry) => entry.id)
  .sort((left, right) => right.length - left.length)

const PROVIDER_PREFIXES = [
  'anthropic/',
  'openai/',
  'google/',
  'deepseek/',
  'openrouter/',
  'vertex/'
]
const REASONING_SUFFIX_RE = /-(minimal|low|medium|high|xhigh|auto|none|thinking)$/
const DATE_SUFFIX_RE = /-(20\d{6}|20\d{2}-\d{2}-\d{2}|\d{4})$/
const PAREN_TIER_RE = /\s*\([^()]+\)\s*$/

/**
 * Normalizes a model identifier for lookup and custom pricing storage keys.
 */
export function normalizeModelPricingKey(model: string | null | undefined): string {
  if (typeof model !== 'string') {
    return ''
  }
  let normalized = model.trim().toLowerCase()
  if (!normalized) {
    return ''
  }
  for (const prefix of PROVIDER_PREFIXES) {
    if (normalized.startsWith(prefix)) {
      normalized = normalized.slice(prefix.length)
      break
    }
  }
  // Strip trailing parenthesized reasoning tier like "gpt-5.3-codex (high)"
  normalized = normalized.replace(PAREN_TIER_RE, '').trim()
  // Strip trailing "@20250514" or ":thinking" tags
  const atIndex = normalized.indexOf('@')
  if (atIndex > 0) {
    normalized = normalized.slice(0, atIndex)
  }
  const colonIndex = normalized.indexOf(':')
  if (colonIndex > 0) {
    normalized = normalized.slice(0, colonIndex)
  }
  return normalized.trim()
}

function stripNormalizationSuffixes(normalized: string): string {
  let current = normalized
  // Iteratively strip reasoning/date suffixes (e.g. claude-sonnet-4-5-20250929-thinking)
  for (let i = 0; i < 3; i += 1) {
    const next = current.replace(REASONING_SUFFIX_RE, '').replace(DATE_SUFFIX_RE, '')
    if (next === current) {
      break
    }
    current = next
  }
  return current
}

function matchFromTable(
  normalized: string,
  exactLookup: (key: string) => ModelTokenPricing | undefined,
  sortedKeys: readonly string[]
): { matchedKey: string; pricing: ModelTokenPricing } | null {
  const direct = exactLookup(normalized)
  if (direct) {
    return { matchedKey: normalized, pricing: direct }
  }
  const stripped = stripNormalizationSuffixes(normalized)
  if (stripped !== normalized) {
    const strippedMatch = exactLookup(stripped)
    if (strippedMatch) {
      return { matchedKey: stripped, pricing: strippedMatch }
    }
  }
  // Prefix / family fallback (boundary-checked so gpt-4 does not match gpt-40)
  for (const candidate of sortedKeys) {
    if (
      stripped.startsWith(`${candidate}-`) ||
      stripped.startsWith(`${candidate}.`) ||
      normalized.startsWith(`${candidate}-`) ||
      normalized.startsWith(`${candidate}.`)
    ) {
      const pricing = exactLookup(candidate)
      if (pricing) {
        return { matchedKey: candidate, pricing }
      }
    }
  }
  return null
}

/**
 * Resolves pricing for a model name: checks custom overrides first, then built-in defaults.
 * Returns null for unknown/unpriced models instead of throwing or producing NaN.
 */
export function resolveModelPricing(
  model: string | null | undefined,
  customPricing?: Readonly<Record<string, ModelTokenPricing>>
): ResolvedModelPricing | null {
  const normalized = normalizeModelPricingKey(model)
  if (!normalized) {
    return null
  }

  if (customPricing) {
    const customKeys = Object.keys(customPricing).sort((a, b) => b.length - a.length)
    const customMatch = matchFromTable(normalized, (key) => customPricing[key], customKeys)
    if (customMatch) {
      return {
        pricing: customMatch.pricing,
        source: 'custom',
        matchedKey: customMatch.matchedKey
      }
    }
  }

  const defaultMatch = matchFromTable(
    normalized,
    (key) => DEFAULT_MODEL_PRICING_MAP.get(key),
    PREFIX_SORTED_DEFAULT_IDS
  )
  if (defaultMatch) {
    return {
      pricing: defaultMatch.pricing,
      source: 'default',
      matchedKey: defaultMatch.matchedKey
    }
  }

  return null
}

export function listDefaultModelPricing(): readonly DefaultModelPricingEntry[] {
  return DEFAULT_MODEL_PRICING_LIST
}
