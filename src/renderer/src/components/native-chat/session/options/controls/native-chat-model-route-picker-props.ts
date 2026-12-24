import type { ReactNode } from 'react'
import type { useOfficialModelCatalog } from '@/hooks/use-cc-switch-model-catalog'
import type {
  SessionOptionSelectChoice,
  SessionOptionsCliUpdate
} from '../../../../../../../shared/native-chat/input/native-chat-session-options'
import type { AgentSessionModelOption } from '../../../../../../../shared/agent-session/options/model-catalog/agent-session-model-option'
import type {
  CcSwitchCatalogError,
  CcSwitchNativeAccount,
  CcSwitchProvider
} from '../../../../../../../shared/cc-switch/cc-switch-types'
import type { NativeChatModelBrand } from './native-chat-model-brand'
import type { NativeChatSourceBrowse } from './NativeChatModelSources'
import type { ModelRouteClientApp } from './use-antigravity-provider-sources'

export type NativeChatModelRoutePickerProps = {
  app?: ModelRouteClientApp
  choices: readonly SessionOptionSelectChoice[]
  catalog?: ReturnType<typeof useOfficialModelCatalog>
  antigravityModels?: {
    models: readonly AgentSessionModelOption[]
    loading: boolean
    error: CcSwitchCatalogError | null
    refresh: () => void
  }
  currentValue: string | undefined
  currentProvider?: string
  client?: {
    value: ModelRouteClientApp
    current: ModelRouteClientApp
  }
  providers: readonly CcSwitchProvider[]
  dshProviders?: readonly CcSwitchProvider[]
  canUseNative: boolean
  canChangeRoute: boolean
  canChangeCurrentRouteOptions?: boolean
  readOnlyReason: string | null
  nativeReadOnlyReason?: string | null
  nativeAccount?: CcSwitchNativeAccount
  onManageAccount?: () => void
  sourceError?: string | null
  onRefresh?: () => void
  busy: boolean
  cliUpdate?: SessionOptionsCliUpdate
  onSelect: (model: string, provider?: CcSwitchProvider, sourceOnly?: boolean) => Promise<void>
  onStartChat?: (model: string, provider?: CcSwitchProvider) => Promise<void>
  surface?: 'combined' | 'models'
  browse?: NativeChatSourceBrowse | null
  onBrowseSources?: () => void
  onBrowseBrand?: (brand: NativeChatModelBrand) => void
  availableBrands?: ReadonlySet<NativeChatModelBrand>
  footer?: ReactNode
  footerReadOnlyReason?: string | null
  railFooter?: ReactNode
}
