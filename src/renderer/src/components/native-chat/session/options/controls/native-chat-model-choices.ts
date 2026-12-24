import type { SessionOptionSelectChoice } from '../../../../../../../shared/native-chat/input/native-chat-session-options'
import type { CcSwitchProvider } from '../../../../../../../shared/cc-switch/cc-switch-types'

/**
 * 模型清单与提供商解耦：provider 决定有哪些模型。
 *
 * CC Switch 里每个 provider 自带一份 models（从它的 env 解析出的
 * 实际可请求模型，比如 Kernex 底下配的 gemini）。选哪个 provider
 * 就该看到哪个 provider 的模型，而不是全局按 app 的官方目录。
 *
 * 优先级：
 *   1. antigravity 自己的动态目录
 *   2. 原生（无 provider）会话的 choices
 *   3. 选中 provider 的 models
 *   4. 官方目录（provider 没配 models 时的兜底）
 */
export function resolveModelChoices(input: {
  usesAntigravityCatalog: boolean
  antigravityChoices: readonly SessionOptionSelectChoice[]
  usesNativeCatalog: boolean
  nativeChoices: readonly SessionOptionSelectChoice[]
  provider: CcSwitchProvider | undefined
  officialChoices: readonly SessionOptionSelectChoice[]
}): SessionOptionSelectChoice[] {
  if (input.usesAntigravityCatalog) {
    return [...input.antigravityChoices]
  }
  if (input.usesNativeCatalog) {
    return [...input.nativeChoices]
  }
  const providerModels = input.provider?.models
  if (providerModels && providerModels.length > 0) {
    return providerModels.map((entry) => ({ value: entry.id, label: entry.label }))
  }
  return [...input.officialChoices]
}

export function antigravityRouteChoices(input: {
  provider: CcSwitchProvider | undefined
  antigravityModels:
    | { models: readonly { id: string; label: string; description?: string }[] }
    | undefined
  app: string | undefined
  choices: readonly SessionOptionSelectChoice[]
}): SessionOptionSelectChoice[] {
  if (input.provider?.subscription && !input.provider.current) {
    return input.provider.models.map((entry) => ({ value: entry.id, label: entry.label }))
  }
  if (!input.antigravityModels && input.app === 'antigravity') {
    return [...input.choices]
  }
  return (
    input.antigravityModels?.models.map((entry) => ({
      value: entry.id,
      label: entry.label,
      description: entry.description
    })) ?? []
  )
}

/** provider 自带模型时，官方目录的 loading/error 不该影响这个面板。 */
export function providerSuppliesOwnModels(provider: CcSwitchProvider | undefined): boolean {
  return (provider?.models?.length ?? 0) > 0
}
