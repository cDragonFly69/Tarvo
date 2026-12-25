import { useMemo } from 'react'
import { useAppStore } from '@/store'
import type { SessionInspectorQuery } from '../../../../../shared/session-inspector/session-inspector-types'

export function useComposerInspectorQuery(
  terminalTabId: string,
  workspacePath: string | undefined,
  contextWindowTokens: number | undefined
): SessionInspectorQuery {
  const transcriptPath = useAppStore(
    (state) =>
      state.agentConversationsByPaneKey[terminalTabId]?.providerSession?.transcriptPath ?? ''
  )
  const provider = useAppStore(
    (state) => state.agentConversationsByPaneKey[terminalTabId]?.agent ?? ''
  )
  const sessionId = useAppStore(
    (state) => state.agentConversationsByPaneKey[terminalTabId]?.providerSession?.id ?? ''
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
