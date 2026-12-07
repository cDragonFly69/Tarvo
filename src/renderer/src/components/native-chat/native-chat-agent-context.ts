import { createContext, useContext } from 'react'

/** Active agent id for the enclosing native-chat surface (e.g. 'antigravity', 'claude', 'codex'). */
export const NativeChatAgentContext = createContext<string | undefined>(undefined)

export function useNativeChatAgent(): string | undefined {
  return useContext(NativeChatAgentContext)
}

export function useIsAntigravityNativeChat(): boolean {
  return useContext(NativeChatAgentContext) === 'antigravity'
}
