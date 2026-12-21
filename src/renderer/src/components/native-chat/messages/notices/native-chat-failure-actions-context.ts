import { createContext, useContext } from 'react'

export type NativeChatFailureActions = {
  /** Resend the last user prompt to retry a failed response. */
  retry?: () => void
  /** Open the chat's existing account or model switch entry. */
  switchAccountOrModel?: (target?: 'providers') => void
}

const EMPTY_FAILURE_ACTIONS: NativeChatFailureActions = {}

export const NativeChatFailureActionsContext =
  createContext<NativeChatFailureActions>(EMPTY_FAILURE_ACTIONS)

export function useNativeChatFailureActions(): NativeChatFailureActions {
  return useContext(NativeChatFailureActionsContext)
}
