import { createContext, useContext } from 'react'
import type { AccountOwner } from '@/runtime/provider-accounts/ownership/wsl-host-account-owner'
import type {
  QuotaSwitchAccountItem,
  QuotaSwitchModelChoiceInput,
  QuotaSwitchModelItem
} from './quota-switch-model'

export type NativeChatQuotaSwitchData = {
  agent?: string
  sessionId?: string
  target?: AccountOwner['target']
  currentModel?: string
  modelChoices?: readonly QuotaSwitchModelChoiceInput[]
  onSelectModel?: (modelId: string) => Promise<void> | void
  accounts?: readonly QuotaSwitchAccountItem[]
  models?: readonly QuotaSwitchModelItem[]
  onRefreshQuota?: () => Promise<void> | void
  onAddAccount?: () => void
}

export type NativeChatFailureActions = {
  /** Resend the last user prompt to retry a failed response. */
  retry?: () => void
  /** Open the chat's existing account or model switch entry. */
  switchAccountOrModel?: (target?: 'providers') => void
  /** Optional session data and handlers for the inline quota quick-switch popover. */
  quotaSwitch?: NativeChatQuotaSwitchData
}

const EMPTY_FAILURE_ACTIONS: NativeChatFailureActions = {}

export const NativeChatFailureActionsContext =
  createContext<NativeChatFailureActions>(EMPTY_FAILURE_ACTIONS)

export function useNativeChatFailureActions(): NativeChatFailureActions {
  return useContext(NativeChatFailureActionsContext)
}
