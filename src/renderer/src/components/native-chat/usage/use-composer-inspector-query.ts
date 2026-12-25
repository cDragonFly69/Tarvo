import { useMemo } from 'react'
import { useAppStore } from '@/store'
import type { SessionInspectorQuery } from '../../../../../shared/session-inspector/session-inspector-types'

type ConversationLike = {
  agent?: string
  providerSession?: {
    id?: string
    transcriptPath?: string
  } | null
}

export function resolveComposerConversation<T extends ConversationLike>(
  conversations: Record<string, T> | undefined,
  paneKey: string | undefined,
  terminalTabId: string | undefined
): T | undefined {
  if (!conversations) {
    return undefined
  }
  const normalizedPaneKey = paneKey?.trim()
  if (normalizedPaneKey && conversations[normalizedPaneKey]) {
    return conversations[normalizedPaneKey]
  }
  const normalizedTabId = terminalTabId?.trim()
  if (!normalizedTabId) {
    return undefined
  }
  if (conversations[normalizedTabId]) {
    return conversations[normalizedTabId]
  }
  const prefix = `${normalizedTabId}:`
  for (const [key, value] of Object.entries(conversations)) {
    if (key.startsWith(prefix)) {
      return value
    }
  }
  return undefined
}

export function useComposerInspectorQuery(
  paneKey: string | undefined,
  terminalTabId: string,
  workspacePath: string | undefined,
  contextWindowTokens: number | undefined
): SessionInspectorQuery {
  const transcriptPath = useAppStore(
    (state) =>
      resolveComposerConversation(state.agentConversationsByPaneKey, paneKey, terminalTabId)
        ?.providerSession?.transcriptPath ?? ''
  )
  const provider = useAppStore(
    (state) =>
      resolveComposerConversation(state.agentConversationsByPaneKey, paneKey, terminalTabId)
        ?.agent ?? ''
  )
  const sessionId = useAppStore(
    (state) =>
      resolveComposerConversation(state.agentConversationsByPaneKey, paneKey, terminalTabId)
        ?.providerSession?.id ?? ''
  )
  return useMemo(
    () => ({
      provider: provider || 'workspace',
      sessionId: sessionId || undefined,
      workspacePath: workspacePath || undefined,
      transcriptPath: transcriptPath || undefined,
      contextWindowTokens
    }),
    [provider, sessionId, workspacePath, transcriptPath, contextWindowTokens]
  )
}
