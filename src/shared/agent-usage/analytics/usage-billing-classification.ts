import type { UsageBillingSource, UsageLogEntry, UsageLogProvider } from './usage-log-types'

export type UsageBillingProviderConfig = {
  /** Billing mode currently active for this provider (from CC Switch or local account config). */
  billing?: UsageBillingSource
  /** Display label for the active API provider; subscriptions keep the built-in label. */
  label?: string
  /** Signed-in account label for subscriptions. */
  account?: string
}

export type UsageBillingContext = {
  providers?: Partial<Record<UsageLogProvider, UsageBillingProviderConfig>>
  /** Known provider/API source labels mapped to their billing mode. */
  sources?: Readonly<Record<string, UsageBillingSource>>
  /** Known account labels mapped to their billing mode. */
  accounts?: Readonly<Record<string, UsageBillingSource>>
}

export type UsageBillingProviderSource = {
  id: string
  name: string
  authentication?: 'api' | 'official'
  subscription?: true
  current: boolean
}

export type UsageBillingProviderSourceInput = {
  app: UsageLogProvider
  providers: readonly UsageBillingProviderSource[]
  currentAccount?: string | null
}

export const USAGE_BILLING_PROVIDER_DEFAULTS: Readonly<
  Record<UsageLogProvider, { label: string; billing: UsageBillingSource }>
> = {
  claude: { label: 'Claude', billing: 'subscription' },
  codex: { label: 'Codex Plus', billing: 'subscription' },
  opencode: { label: 'OpenCode', billing: 'api' },
  muse: { label: 'Muse Code', billing: 'subscription' },
  antigravity: { label: 'Antigravity', billing: 'subscription' }
}

export const USAGE_LOG_PROVIDER_ORDER: readonly UsageLogProvider[] = [
  'claude',
  'codex',
  'opencode',
  'muse',
  'antigravity'
]

const API_BRAND_SIGNAL = /kernex|bitwise|deepseek|openrouter|siliconflow|dashscope|moonshot|zhipu/i
const API_WORD_SIGNAL =
  /(?:^|[^a-z0-9])(api|apikey|api[-_ ]?key|gateway|router|relay|proxy|endpoint)(?=$|[^a-z0-9])/i
const API_CJK_SIGNAL = /中转|代理|接口/
const SUBSCRIPTION_SIGNAL =
  /(?:^|[^a-z0-9])(oauth|official|subscription|plus|pro|max|chatgpt|google|gmail|antigravity|account:system)(?=$|[^a-z0-9])|订阅|会员/i
const ACCOUNT_PROVIDER_PREFIX = /^(?:account:|antigravity-account:)/
const API_PROVIDER_PREFIX = /^ccs-/

export function normalizeUsageBillingKey(value: string): string {
  return value.trim().toLowerCase()
}

export function usageBillingFromValue(value: unknown): UsageBillingSource | null {
  return value === 'subscription' || value === 'api' ? value : null
}

function hasApiSignal(text: string): boolean {
  return API_BRAND_SIGNAL.test(text) || API_WORD_SIGNAL.test(text) || API_CJK_SIGNAL.test(text)
}

function hasSubscriptionSignal(text: string): boolean {
  return SUBSCRIPTION_SIGNAL.test(text)
}

function lookupBillingMap(
  map: Readonly<Record<string, UsageBillingSource>> | undefined,
  value: string | null | undefined
): UsageBillingSource | null {
  if (!map || !value) {
    return null
  }
  const trimmed = value.trim()
  if (!trimmed) {
    return null
  }
  const direct = usageBillingFromValue(map[trimmed])
  if (direct) {
    return direct
  }
  const normalized = normalizeUsageBillingKey(trimmed)
  for (const [key, source] of Object.entries(map)) {
    if (normalizeUsageBillingKey(key) === normalized) {
      return usageBillingFromValue(source)
    }
  }
  return null
}

export function inferUsageBillingFromProvider(
  provider: UsageBillingProviderSource
): UsageBillingSource | null {
  if (provider.authentication === 'official' || provider.subscription === true) {
    return 'subscription'
  }
  if (provider.authentication === 'api') {
    return 'api'
  }
  if (ACCOUNT_PROVIDER_PREFIX.test(provider.id)) {
    return 'subscription'
  }
  if (API_PROVIDER_PREFIX.test(provider.id)) {
    return 'api'
  }
  if (hasApiSignal(provider.name)) {
    return 'api'
  }
  return hasSubscriptionSignal(provider.name) ? 'subscription' : null
}

/** Classifies one usage record. Unknown records fall back to the provider default instead of dropping. */
export function classifyUsageBilling(
  entry: Pick<UsageLogEntry, 'provider' | 'source' | 'account' | 'billing'>,
  context?: UsageBillingContext
): UsageBillingSource {
  const explicit = usageBillingFromValue(entry.billing)
  if (explicit) {
    return explicit
  }
  const bySource = lookupBillingMap(context?.sources, entry.source)
  if (bySource) {
    return bySource
  }
  const byAccount = lookupBillingMap(context?.accounts, entry.account)
  if (byAccount) {
    return byAccount
  }
  const text = [entry.source, entry.account].filter(Boolean).join(' ')
  if (text) {
    if (hasApiSignal(text)) {
      return 'api'
    }
    if (hasSubscriptionSignal(text)) {
      return 'subscription'
    }
  }
  const configured = usageBillingFromValue(context?.providers?.[entry.provider]?.billing)
  return configured ?? USAGE_BILLING_PROVIDER_DEFAULTS[entry.provider].billing
}

/** Builds classification context from CC Switch providers/accounts and local account state. */
export function buildUsageBillingContext(
  input: readonly UsageBillingProviderSourceInput[]
): UsageBillingContext {
  const providers: Partial<Record<UsageLogProvider, UsageBillingProviderConfig>> = {}
  const sources: Record<string, UsageBillingSource> = {}
  const accounts: Record<string, UsageBillingSource> = {}

  for (const item of input) {
    let currentBilling: UsageBillingSource | null = null
    let currentLabel: string | undefined
    let currentAccount: string | undefined

    for (const provider of item.providers) {
      const billing = inferUsageBillingFromProvider(provider)
      const nameKey = normalizeUsageBillingKey(provider.name)
      const idKey = normalizeUsageBillingKey(provider.id)
      if (billing) {
        if (nameKey) {
          sources[nameKey] = billing
        }
        if (idKey) {
          sources[idKey] = billing
        }
        if (
          billing === 'subscription' ||
          provider.authentication === 'official' ||
          provider.subscription === true ||
          ACCOUNT_PROVIDER_PREFIX.test(provider.id)
        ) {
          if (nameKey) {
            accounts[nameKey] = billing
          }
          if (idKey) {
            accounts[idKey] = billing
          }
        }
      }
    }

    const currentProviders = item.providers.filter((provider) => provider.current)
    const current =
      currentProviders.find((provider) => provider.authentication === 'api') ?? currentProviders[0]
    if (current) {
      currentBilling = inferUsageBillingFromProvider(current)
      if (currentBilling === 'api' && current.name.trim()) {
        currentLabel = current.name.trim()
      }
      if (currentBilling === 'subscription' && current.name.trim()) {
        currentAccount = current.name.trim()
      }
    }
    const explicitAccount = item.currentAccount?.trim()
    if (explicitAccount) {
      currentAccount = explicitAccount
    }

    const entry: UsageBillingProviderConfig = {}
    if (currentBilling) {
      entry.billing = currentBilling
    }
    if (currentLabel) {
      entry.label = currentLabel
    }
    if (currentAccount) {
      entry.account = currentAccount
    }
    providers[item.app] = entry
  }

  return { providers, sources, accounts }
}

const GENERIC_SOURCES = new Set([
  'tavro',
  'antigravity',
  'antigravity-cli',
  'claude',
  'claude-code',
  'codex',
  'chatgpt',
  'official',
  'system'
])

export type UsageBillingRowIdentity = {
  key: string
  label: string
  detail: string | null
}

/** Resolves the provider/account row a usage record belongs to, stably across refreshes. */
export function resolveUsageBillingRowIdentity(
  entry: Pick<UsageLogEntry, 'provider' | 'source' | 'account'>,
  billing: UsageBillingSource,
  context?: UsageBillingContext
): UsageBillingRowIdentity {
  const providerConfig = context?.providers?.[entry.provider]
  const source = entry.source?.trim() || null
  const account = entry.account?.trim() || null
  const sourceConfigured = source ? lookupBillingMap(context?.sources, source) !== null : false
  const sourceIsGeneric = source ? GENERIC_SOURCES.has(normalizeUsageBillingKey(source)) : false
  const useSourceAsLabel =
    source !== null &&
    (billing === 'api'
      ? !sourceIsGeneric || sourceConfigured
      : sourceConfigured && !sourceIsGeneric)
  const configuredLabel = providerConfig?.label?.trim() || null
  const label = useSourceAsLabel
    ? source
    : billing === 'api' && configuredLabel
      ? configuredLabel
      : USAGE_BILLING_PROVIDER_DEFAULTS[entry.provider].label
  const configuredAccount =
    billing === 'subscription' ? providerConfig?.account?.trim() || null : null
  const sourceMatchesConfiguredLabel =
    !configuredLabel ||
    !source ||
    normalizeUsageBillingKey(source) === normalizeUsageBillingKey(configuredLabel)
  const detail =
    account ??
    (source === null || !useSourceAsLabel || sourceMatchesConfiguredLabel
      ? configuredAccount
      : null)
  const normalizedDetail = detail || null
  return {
    key: [
      billing,
      entry.provider,
      normalizeUsageBillingKey(label),
      normalizeUsageBillingKey(normalizedDetail ?? '')
    ].join('|'),
    label,
    detail: normalizedDetail
  }
}
