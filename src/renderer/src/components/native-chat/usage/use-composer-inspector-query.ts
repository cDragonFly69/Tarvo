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
  if (normalizedPaneKey) {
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
  const matching = Object.keys(conversations).filter((key) => key.startsWith(prefix))
  return matching.length === 1 ? conversations[matching[0]] : undefined
}

export type ComposerInspectorSessionContext = {
  agent: string
  sessionId: string
  memberName?: string
  providerSessionId?: string
  transcriptPath?: string
  modelLabel?: string
}

export function resolveComposerInspectorQuery(input: {
  conversation?: ConversationLike
  structured?: ComposerInspectorSessionContext
  workspacePath?: string
  contextWindowTokens?: number
}): SessionInspectorQuery {
  // Select one owner before resolving any identifiers, including the transcript.
  const { structured, conversation } = input
  const providerSession = structured ? undefined : conversation?.providerSession
  const sessionId =
    structured?.providerSessionId?.trim() ||
    structured?.sessionId.trim() ||
    providerSession?.id?.trim() ||
    undefined
  const transcriptPath =
    structured?.transcriptPath?.trim() || providerSession?.transcriptPath?.trim() || undefined
  return {
    provider: (structured ?? conversation)?.agent?.trim() || 'workspace',
    sessionId,
    // A workspace-wide marker file is not a session-specific recording.
    workspacePath: transcriptPath ? input.workspacePath?.trim() || undefined : undefined,
    transcriptPath,
    modelLabel: structured?.modelLabel?.trim() || undefined,
    contextWindowTokens: input.contextWindowTokens
  }
}

export function useComposerInspectorQuery(
  paneKey: string | undefined,
  terminalTabId: string,
  workspacePath: string | undefined,
  contextWindowTokens: number | undefined,
  structured?: ComposerInspectorSessionContext | null
): SessionInspectorQuery | undefined {
  const conversation = useAppStore((state) =>
    structured === undefined
      ? resolveComposerConversation(state.agentConversationsByPaneKey, paneKey, terminalTabId)
      : undefined
  )
  const query = resolveComposerInspectorQuery({
    conversation,
    structured: structured ?? undefined,
    workspacePath,
    contextWindowTokens
  })
  const { provider, sessionId, transcriptPath, modelLabel, workspacePath: root } = query
  return useMemo(
    () =>
      sessionId || transcriptPath
        ? {
            provider,
            sessionId,
            transcriptPath,
            modelLabel,
            workspacePath: root,
            contextWindowTokens
          }
        : undefined,
    [provider, sessionId, transcriptPath, modelLabel, root, contextWindowTokens]
  )
}
