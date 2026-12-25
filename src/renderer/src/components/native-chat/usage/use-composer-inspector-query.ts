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

export type ComposerInspectorSessionContext = {
  agent?: string
  sessionId?: string
  providerSessionId?: string
  transcriptPath?: string
  modelLabel?: string
  liveUsedTokens?: number
  liveCacheReadTokens?: number
  liveCacheHitPercent?: number | null
  liveOutputTokens?: number
  liveDurationMs?: number | null
}

export function resolveComposerInspectorQuery(input: {
  conversation?: ConversationLike
  structured?: ComposerInspectorSessionContext
  workspacePath?: string
  contextWindowTokens?: number
}): SessionInspectorQuery {
  const provider =
    input.structured?.agent?.trim() || input.conversation?.agent?.trim() || 'workspace'
  const sessionId =
    input.structured?.providerSessionId?.trim() ||
    input.structured?.sessionId?.trim() ||
    input.conversation?.providerSession?.id?.trim() ||
    undefined
  const transcriptPath =
    input.structured?.transcriptPath?.trim() ||
    input.conversation?.providerSession?.transcriptPath?.trim() ||
    undefined
  const modelLabel = input.structured?.modelLabel?.trim() || undefined
  const liveUsedTokens =
    typeof input.structured?.liveUsedTokens === 'number' && input.structured.liveUsedTokens > 0
      ? Math.round(input.structured.liveUsedTokens)
      : undefined
  const liveCacheReadTokens =
    typeof input.structured?.liveCacheReadTokens === 'number' &&
    input.structured.liveCacheReadTokens > 0
      ? Math.round(input.structured.liveCacheReadTokens)
      : undefined
  const liveCacheHitPercent =
    typeof input.structured?.liveCacheHitPercent === 'number' &&
    Number.isFinite(input.structured.liveCacheHitPercent)
      ? Math.max(0, Math.min(100, Math.round(input.structured.liveCacheHitPercent)))
      : undefined
  const liveOutputTokens =
    typeof input.structured?.liveOutputTokens === 'number' && input.structured.liveOutputTokens > 0
      ? Math.round(input.structured.liveOutputTokens)
      : undefined
  const liveDurationMs =
    typeof input.structured?.liveDurationMs === 'number' && input.structured.liveDurationMs > 0
      ? Math.round(input.structured.liveDurationMs)
      : undefined
  return {
    provider,
    sessionId,
    workspacePath: input.workspacePath?.trim() || undefined,
    transcriptPath,
    modelLabel,
    contextWindowTokens: input.contextWindowTokens,
    liveUsedTokens,
    liveCacheReadTokens,
    liveCacheHitPercent,
    liveOutputTokens,
    liveDurationMs
  }
}

export function useComposerInspectorQuery(
  paneKey: string | undefined,
  terminalTabId: string,
  workspacePath: string | undefined,
  contextWindowTokens: number | undefined,
  structured?: ComposerInspectorSessionContext
): SessionInspectorQuery {
  const fallbackTranscriptPath = useAppStore(
    (state) =>
      resolveComposerConversation(state.agentConversationsByPaneKey, paneKey, terminalTabId)
        ?.providerSession?.transcriptPath ?? ''
  )
  const fallbackProvider = useAppStore(
    (state) =>
      resolveComposerConversation(state.agentConversationsByPaneKey, paneKey, terminalTabId)
        ?.agent ?? ''
  )
  const fallbackSessionId = useAppStore(
    (state) =>
      resolveComposerConversation(state.agentConversationsByPaneKey, paneKey, terminalTabId)
        ?.providerSession?.id ?? ''
  )
  const agent = structured?.agent
  const structuredSessionId = structured?.sessionId
  const providerSessionId = structured?.providerSessionId
  const structuredTranscriptPath = structured?.transcriptPath
  const modelLabel = structured?.modelLabel
  const liveUsedTokens = structured?.liveUsedTokens
  const liveCacheReadTokens = structured?.liveCacheReadTokens
  const liveCacheHitPercent = structured?.liveCacheHitPercent
  const liveOutputTokens = structured?.liveOutputTokens
  const liveDurationMs = structured?.liveDurationMs

  return useMemo(
    () =>
      resolveComposerInspectorQuery({
        conversation: {
          agent: fallbackProvider || undefined,
          providerSession:
            fallbackSessionId || fallbackTranscriptPath
              ? {
                  id: fallbackSessionId || undefined,
                  transcriptPath: fallbackTranscriptPath || undefined
                }
              : null
        },
        structured: {
          agent,
          sessionId: structuredSessionId,
          providerSessionId,
          transcriptPath: structuredTranscriptPath,
          modelLabel,
          liveUsedTokens,
          liveCacheReadTokens,
          liveCacheHitPercent,
          liveOutputTokens,
          liveDurationMs
        },
        workspacePath,
        contextWindowTokens
      }),
    [
      fallbackProvider,
      fallbackSessionId,
      fallbackTranscriptPath,
      agent,
      structuredSessionId,
      providerSessionId,
      structuredTranscriptPath,
      modelLabel,
      liveUsedTokens,
      liveCacheReadTokens,
      liveCacheHitPercent,
      liveOutputTokens,
      liveDurationMs,
      workspacePath,
      contextWindowTokens
    ]
  )
}
