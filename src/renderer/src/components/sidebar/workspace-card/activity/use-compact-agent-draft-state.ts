import { useCallback, useSyncExternalStore } from 'react'
import {
  readNativeChatComposerDraft,
  subscribeToNativeChatComposerDraft
} from '@/components/native-chat/drafts/native-chat-composer-draft-store'
import { structuredAgentSessionDraftScopeKey } from '@/components/native-chat/drafts/native-chat-draft-scope'
import { getStructuredAgentSessionTabsByPaneKey } from '@/components/native-chat/session/status/structured-agent-session-tabs'
import { useAppStore } from '@/store'

const IMAGE_ONLY_DRAFT_SENTINEL = '\u200B'
const MAX_DRAFT_PREVIEW_CHARS = 60

function readCompactAgentDraftSnapshot(scopeKey: string | null): string | null {
  if (!scopeKey) {
    return null
  }
  const draft = readNativeChatComposerDraft(scopeKey)
  const trimmed = draft.text.trim()
  if (trimmed) {
    return trimmed.length > MAX_DRAFT_PREVIEW_CHARS
      ? `${trimmed.slice(0, MAX_DRAFT_PREVIEW_CHARS)}…`
      : trimmed
  }
  if (draft.images.length > 0) {
    return IMAGE_ONLY_DRAFT_SENTINEL
  }
  return null
}

export function useCompactAgentDraftState(
  worktreeId: string,
  paneKey?: string,
  suppressed = false
): {
  hasDraft: boolean
  draftPreview: string | null
} {
  const scopeKey = useAppStore(
    useCallback(
      (state): string | null => {
        if (suppressed || !paneKey) {
          return null
        }
        const structuredTab = getStructuredAgentSessionTabsByPaneKey(
          state.unifiedTabsByWorktree[worktreeId]
        ).get(paneKey)
        return structuredTab ? structuredAgentSessionDraftScopeKey(structuredTab.entityId) : paneKey
      },
      [paneKey, suppressed, worktreeId]
    )
  )
  const subscribe = useCallback(
    (onStoreChange: () => void) =>
      scopeKey ? subscribeToNativeChatComposerDraft(scopeKey, onStoreChange) : () => {},
    [scopeKey]
  )
  const getSnapshot = useCallback(() => readCompactAgentDraftSnapshot(scopeKey), [scopeKey])
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, () => null)
  if (snapshot === null) {
    return { hasDraft: false, draftPreview: null }
  }
  return {
    hasDraft: true,
    draftPreview: snapshot === IMAGE_ONLY_DRAFT_SENTINEL ? null : snapshot
  }
}
