import type { Translate } from '@/i18n/use-translate'
import type {
  CcSwitchApp,
  CcSwitchProvider
} from '../../../../../../../shared/cc-switch/cc-switch-types'

export const CORE_MODEL_BRANDS = ['openai', 'anthropic', 'google', 'deepseek', 'zhipu'] as const
export const MODEL_BRAND_ORDER = [
  'openai',
  'anthropic',
  'xai',
  'google',
  'deepseek',
  'zhipu',
  'qwen',
  'kimi',
  'minimax',
  'mistral',
  'other'
] as const
export type NativeChatModelBrand = (typeof MODEL_BRAND_ORDER)[number]

export function modelBrandPublisher(brand: NativeChatModelBrand, t: Translate): string {
  switch (brand) {
    case 'openai':
      return 'OpenAI'
    case 'anthropic':
      return 'Anthropic'
    case 'google':
      return 'Google'
    case 'zhipu':
      return 'Zhipu AI'
    case 'other':
      return ''
    default:
      return modelBrandName(brand, t)
  }
}

export function modelBrandShortName(brand: NativeChatModelBrand | 'all', t: Translate): string {
  switch (brand) {
    case 'all':
      return t('modelRoute.brandShort.all', 'All')
    case 'openai':
      return 'OpenAI'
    case 'anthropic':
      return 'Claude'
    case 'google':
      return 'Google'
    case 'xai':
      return t('modelRoute.brandShort.xai', 'Grok')
    case 'deepseek':
      return 'DeepSeek'
    case 'zhipu':
      return 'Zhipu'
    case 'qwen':
      return 'Qwen'
    case 'kimi':
      return 'Kimi'
    case 'minimax':
      return 'MiniMax'
    case 'mistral':
      return 'Mistral'
    case 'other':
      return t('modelRoute.brandShort.other', 'Other')
  }
}

export function modelBrandName(brand: NativeChatModelBrand | 'all', t: Translate): string {
  switch (brand) {
    case 'all':
      return t('modelRoute.allBrands', 'All AI providers')
    case 'openai':
      return t('modelRoute.openai', 'GPT · OpenAI')
    case 'anthropic':
      return t('modelRoute.anthropic', 'Claude · Anthropic')
    case 'google':
      return t('modelRoute.gemini', 'Gemini')
    case 'deepseek':
      return 'DeepSeek'
    case 'zhipu':
      return 'Zhipu'
    case 'xai':
      return t('modelRoute.grok', 'Grok')
    case 'qwen':
      return 'Qwen'
    case 'kimi':
      return 'Kimi'
    case 'minimax':
      return 'MiniMax'
    case 'mistral':
      return 'Mistral'
    case 'other':
      return t('modelRoute.otherBrands', 'Other AI providers')
  }
}

const brandsByPattern: readonly [NativeChatModelBrand, RegExp][] = [
  ['deepseek', /deep[ -]?seek|深度求索/i],
  ['zhipu', /(?:^|[^a-z])(?:(?:chat)?glm(?:[-_. ]?\d|\b)|z[.-]?ai(?:[/. -]|$))|zhipu|智谱/i],
  ['google', /gemini|gemma|google|谷歌/i],
  ['xai', /grok|(?:^|[^a-z])x[.-]?ai(?:\b|$)/i],
  ['qwen', /qwen|qwq|通义|千问/i],
  ['kimi', /kimi|moonshot|月之暗面/i],
  ['minimax', /minimax|海螺/i],
  ['mistral', /mistral|mixtral|codestral|devstral|ministral|pixtral/i],
  ['anthropic', /anthropic|claude|opus|sonnet|haiku|fable/i],
  ['openai', /openai|gpt|codex|(?:^|[/:])o[134](?:[-.]|$)/i]
]

export function nativeChatModelBrand(model?: string, label?: string): NativeChatModelBrand {
  for (const text of [model, label]) {
    if (text) {
      const match = brandsByPattern.find(([, pattern]) => pattern.test(text))
      if (match) {
        return match[0]
      }
    }
  }
  return 'other'
}

export function clientModelBrand(
  app: CcSwitchApp | 'antigravity' | 'dsh' | 'grok'
): NativeChatModelBrand {
  if (app === 'claude') {
    return 'anthropic'
  }
  if (app === 'antigravity') {
    return 'google'
  }
  if (app === 'dsh') {
    return 'deepseek'
  }
  if (app === 'grok') {
    return 'xai'
  }
  return 'openai'
}

export function agentModelBrand(agent?: string): NativeChatModelBrand {
  if (!agent) {
    return 'other'
  }
  const normalized = agent.trim().toLowerCase()
  if (normalized === 'claude') {
    return 'anthropic'
  }
  if (normalized === 'codex') {
    return 'openai'
  }
  if (normalized === 'antigravity' || normalized === 'gemini') {
    return 'google'
  }
  if (normalized === 'dsh') {
    return 'deepseek'
  }
  if (normalized === 'grok') {
    return 'xai'
  }
  return nativeChatModelBrand(normalized)
}

export function providerMatchesBrand(
  provider: CcSwitchProvider,
  brand: NativeChatModelBrand
): boolean {
  if (nativeChatModelBrand(provider.name) === brand) {
    return true
  }
  return provider.models.some((model) => nativeChatModelBrand(model.id, model.label) === brand)
}

export function collectConfiguredBrands(input: {
  currentApp?: CcSwitchApp | 'dsh' | 'grok'
  currentModel?: string
  providers: readonly CcSwitchProvider[]
  alternateApp: CcSwitchApp
  alternateProviders: readonly CcSwitchProvider[]
  antigravityProviders: readonly CcSwitchProvider[]
  antigravityModels?: readonly { id: string; label?: string }[]
  extraProviders?: readonly CcSwitchProvider[]
}): Set<NativeChatModelBrand> {
  const brands = new Set<NativeChatModelBrand>()
  if (input.currentApp) {
    brands.add(clientModelBrand(input.currentApp))
  }
  if (input.currentModel) {
    const modelBrand = nativeChatModelBrand(input.currentModel)
    if (modelBrand !== 'other') {
      brands.add(modelBrand)
    }
  }
  if (input.alternateProviders.length > 0) {
    brands.add(clientModelBrand(input.alternateApp))
  }
  if (input.antigravityProviders.length > 0) {
    brands.add('google')
    for (const model of input.antigravityModels ?? []) {
      const modelBrand = nativeChatModelBrand(model.id, model.label)
      if (modelBrand !== 'other') {
        brands.add(modelBrand)
      }
    }
  }
  if ((input.extraProviders ?? []).some((provider) => !provider.unavailableReason)) {
    brands.add('deepseek')
  }
  for (const provider of [
    ...input.providers,
    ...input.alternateProviders,
    ...(input.extraProviders ?? [])
  ]) {
    const nameBrand = nativeChatModelBrand(provider.name)
    if (nameBrand !== 'other') {
      brands.add(nameBrand)
    }
    for (const model of provider.models) {
      const modelBrand = nativeChatModelBrand(model.id, model.label)
      if (modelBrand !== 'other') {
        brands.add(modelBrand)
      }
    }
  }
  return brands
}
