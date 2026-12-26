import type {
  CcSwitchNativeAccount,
  CcSwitchProvider
} from '../../../../../../../shared/cc-switch/cc-switch-types'
import {
  MODEL_BRAND_ORDER,
  nativeChatModelBrand,
  type NativeChatModelBrand
} from './native-chat-model-brand'
import type { ModelRouteClientApp } from './use-antigravity-provider-sources'
import { isProviderAccountAuth } from './provider-auth-mode'

export type ProviderSourceClientGroup = {
  app: ModelRouteClientApp
  providers: readonly CcSwitchProvider[]
  nativeAccount?: CcSwitchNativeAccount
  showNative: boolean
}

export type ProviderSourceCategoryId =
  | 'accounts'
  | ModelRouteClientApp
  | `ccs-brand:${NativeChatModelBrand}`
  | 'ccs-other'
  | 'all'

export type ProviderSourceCategoryItem = {
  id: ProviderSourceCategoryId
  kind: 'accounts' | 'client' | 'ccs-brand' | 'ccs-other' | 'all'
  clientApp?: ModelRouteClientApp
  brand?: NativeChatModelBrand
  count: number
}

const CORE_CLIENT_BRANDS: ReadonlySet<NativeChatModelBrand> = new Set([
  'openai',
  'anthropic',
  'google'
])

export function isOfficialOrSubscriptionProvider(provider: CcSwitchProvider): boolean {
  return isProviderAccountAuth(provider)
}

export function sortProvidersAccountsFirst(
  providers: readonly CcSwitchProvider[]
): CcSwitchProvider[] {
  const accounts: CcSwitchProvider[] = []
  const ccsProviders: CcSwitchProvider[] = []
  for (const provider of providers) {
    if (isOfficialOrSubscriptionProvider(provider)) {
      accounts.push(provider)
    } else {
      ccsProviders.push(provider)
    }
  }
  return [...accounts, ...ccsProviders]
}

export function detectCcsProviderBrand(provider: CcSwitchProvider): NativeChatModelBrand {
  const byName = nativeChatModelBrand(provider.name)
  if (byName !== 'other') {
    return byName
  }
  const modelBrands = new Set<NativeChatModelBrand>()
  for (const model of provider.models) {
    const detected = nativeChatModelBrand(model.id, model.label)
    if (detected !== 'other') {
      modelBrands.add(detected)
    }
  }
  if (modelBrands.size === 1) {
    return modelBrands.values().next().value ?? 'other'
  }
  return 'other'
}

function deduplicateSharedCcsGroups(
  clients: readonly ProviderSourceClientGroup[],
  predicate: (provider: CcSwitchProvider) => boolean
): ProviderSourceClientGroup[] {
  const seen = new Set<string>()
  return clients
    .map((client) => ({
      ...client,
      showNative: false,
      providers: client.providers.filter((provider) => {
        if (isOfficialOrSubscriptionProvider(provider) || !predicate(provider)) {
          return false
        }
        if (seen.has(provider.id)) {
          return false
        }
        seen.add(provider.id)
        return true
      })
    }))
    .filter((client) => client.providers.length > 0)
}

export function buildProviderSourceCategories(
  clients: readonly ProviderSourceClientGroup[]
): ProviderSourceCategoryItem[] {
  const categories: ProviderSourceCategoryItem[] = []
  let totalCount = 0
  let accountCount = 0
  let googleCcsCount = 0
  const seenCcsIds = new Set<string>()
  const ccsBrandCounts = new Map<NativeChatModelBrand, number>()
  let ccsOtherCount = 0

  const antigravityCcsIds = new Set<string>()
  for (const client of clients) {
    if (client.app !== 'antigravity') {
      continue
    }
    for (const provider of client.providers) {
      if (!isOfficialOrSubscriptionProvider(provider)) {
        antigravityCcsIds.add(provider.id)
      }
    }
  }

  for (const client of clients) {
    const clientNative = client.showNative ? 1 : 0
    totalCount += clientNative
    accountCount += clientNative

    for (const provider of client.providers) {
      if (isOfficialOrSubscriptionProvider(provider)) {
        accountCount += 1
        totalCount += 1
        continue
      }
      if (seenCcsIds.has(provider.id)) {
        continue
      }
      seenCcsIds.add(provider.id)
      totalCount += 1
      const brand = detectCcsProviderBrand(provider)
      if (brand === 'google') {
        if (!antigravityCcsIds.has(provider.id)) {
          googleCcsCount += 1
        }
      } else if (client.app === 'dsh' && brand === 'deepseek') {
        // Already listed on the DeepSeek client group.
      } else if (!CORE_CLIENT_BRANDS.has(brand) && brand !== 'other') {
        ccsBrandCounts.set(brand, (ccsBrandCounts.get(brand) ?? 0) + 1)
      } else if (brand === 'other') {
        ccsOtherCount += 1
      }
    }
  }

  if (accountCount > 0) {
    categories.push({ id: 'accounts', kind: 'accounts', count: accountCount })
  }

  let dshCategoryAdded = false
  for (const client of clients) {
    const extraGoogleCcs = client.app === 'antigravity' ? googleCcsCount : 0
    const extraDeepSeekCcs = client.app === 'dsh' ? (ccsBrandCounts.get('deepseek') ?? 0) : 0
    const count =
      (client.showNative ? 1 : 0) + client.providers.length + extraGoogleCcs + extraDeepSeekCcs
    if (count > 0) {
      if (client.app === 'dsh') {
        dshCategoryAdded = true
      }
      categories.push({
        id: client.app,
        kind: 'client',
        clientApp: client.app,
        count
      })
    }
  }

  for (const brand of MODEL_BRAND_ORDER) {
    if (brand === 'deepseek' && dshCategoryAdded) {
      continue
    }
    const count = ccsBrandCounts.get(brand) ?? 0
    if (count > 0) {
      categories.push({
        id: `ccs-brand:${brand}`,
        kind: 'ccs-brand',
        brand,
        count
      })
    }
  }

  if (ccsOtherCount > 0) {
    categories.push({ id: 'ccs-other', kind: 'ccs-other', count: ccsOtherCount })
  }

  categories.push({ id: 'all', kind: 'all', count: totalCount })
  return categories
}

const BRAND_CLIENT_CATEGORY: Partial<Record<NativeChatModelBrand, ProviderSourceCategoryId>> = {
  openai: 'codex',
  anthropic: 'claude',
  google: 'antigravity',
  deepseek: 'dsh',
  xai: 'grok'
}

export function defaultProviderSourceCategory(
  categories: readonly ProviderSourceCategoryItem[],
  preferred?: { brand?: NativeChatModelBrand; app?: ModelRouteClientApp }
): ProviderSourceCategoryId {
  const brand = preferred?.brand
  const candidates: ProviderSourceCategoryId[] = [
    ...(brand && brand !== 'other'
      ? ([BRAND_CLIENT_CATEGORY[brand], `ccs-brand:${brand}`] as (
          | ProviderSourceCategoryId
          | undefined
        )[])
      : []),
    preferred?.app,
    'accounts'
  ].filter((id): id is ProviderSourceCategoryId => Boolean(id))
  return candidates.find((id) => categories.some((category) => category.id === id)) ?? 'all'
}

export function filterClientGroupsForCategory(
  clients: readonly ProviderSourceClientGroup[],
  categoryId: ProviderSourceCategoryId
): ProviderSourceClientGroup[] {
  if (categoryId === 'all') {
    const seenCcsIds = new Set<string>()
    return clients
      .map((client) => ({
        ...client,
        providers: sortProvidersAccountsFirst(
          client.providers.filter((provider) => {
            if (isOfficialOrSubscriptionProvider(provider)) {
              return true
            }
            if (seenCcsIds.has(provider.id)) {
              return false
            }
            seenCcsIds.add(provider.id)
            return true
          })
        )
      }))
      .filter((client) => client.showNative || client.providers.length > 0)
  }

  if (categoryId === 'accounts') {
    return clients
      .map((client) => ({
        ...client,
        providers: client.providers.filter(isOfficialOrSubscriptionProvider)
      }))
      .filter((client) => client.showNative || client.providers.length > 0)
  }

  if (categoryId === 'antigravity') {
    const antigravityIds = new Set<string>()
    const nativeGroups = clients
      .filter((client) => client.app === 'antigravity')
      .map((client) => {
        for (const provider of client.providers) {
          antigravityIds.add(provider.id)
        }
        return {
          ...client,
          providers: sortProvidersAccountsFirst(client.providers)
        }
      })
      .filter((client) => client.showNative || client.providers.length > 0)
    // Surface any remaining CC Switch Gemini API providers not already directly bound to Antigravity.
    const ccsGoogleGroups = deduplicateSharedCcsGroups(
      clients.filter((client) => client.app !== 'antigravity'),
      (provider) =>
        !antigravityIds.has(provider.id) && detectCcsProviderBrand(provider) === 'google'
    )
    return [...nativeGroups, ...ccsGoogleGroups]
  }

  if (categoryId === 'dsh') {
    const nativeGroups = clients
      .filter((client) => client.app === 'dsh')
      .map((client) => ({
        ...client,
        providers: sortProvidersAccountsFirst(client.providers)
      }))
      .filter((client) => client.showNative || client.providers.length > 0)
    const ccsDeepSeekGroups = deduplicateSharedCcsGroups(
      clients.filter((client) => client.app !== 'dsh'),
      (provider) => detectCcsProviderBrand(provider) === 'deepseek'
    )
    return [...nativeGroups, ...ccsDeepSeekGroups]
  }

  if (categoryId === 'grok') {
    return clients.filter(
      (client) => client.app === 'grok' && (client.showNative || client.providers.length > 0)
    )
  }

  if (categoryId === 'codex' || categoryId === 'claude') {
    return clients
      .filter((client) => client.app === categoryId)
      .map((client) => ({
        ...client,
        providers: sortProvidersAccountsFirst(client.providers)
      }))
      .filter((client) => client.showNative || client.providers.length > 0)
  }

  if (categoryId === 'ccs-other') {
    return deduplicateSharedCcsGroups(
      clients,
      (provider) => detectCcsProviderBrand(provider) === 'other'
    )
  }

  const brand = categoryId.slice('ccs-brand:'.length) as NativeChatModelBrand
  return deduplicateSharedCcsGroups(
    clients,
    (provider) => detectCcsProviderBrand(provider) === brand
  )
}
