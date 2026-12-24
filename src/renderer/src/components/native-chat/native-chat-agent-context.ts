import { agentRuntimeId } from '../../../../shared/native-chat/agent-runtime'
import { createContext, useContext } from 'react'

/** Active agent id for the enclosing native-chat surface (e.g. 'antigravity', 'claude', 'codex'). */
export const NativeChatAgentContext = createContext<string | undefined>(undefined)

export function useNativeChatAgent(): string | undefined {
  return useContext(NativeChatAgentContext)
}

export function useIsAntigravityNativeChat(): boolean {
  return agentRuntimeId(useNativeChatAgent()) === 'antigravity'
}

export function useIsGrokNativeChat(): boolean {
  return agentRuntimeId(useNativeChatAgent()) === 'grok-build'
}
