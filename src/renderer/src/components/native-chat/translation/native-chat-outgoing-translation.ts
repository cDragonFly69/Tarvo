import { useSyncExternalStore } from 'react'
import { createNonSecureContextUuid } from '../../../../../shared/identifiers/non-secure-context-uuid'
import { needsTranslation } from '../../../../../shared/tavro-tools/chat-translation-text'
import {
  readNativeChatComposerDraft,
  subscribeToNativeChatComposerDraft
} from '../drafts/native-chat-composer-draft-store'
import {
  sameNativeChatComposerDraftDocument,
  sameNativeChatComposerDraftImages
} from '../drafts/native-chat-composer-draft-comparison'
import { readNativeChatTranslationState } from './native-chat-translation-state'

const requests = new Map<string, { scope: string; cancel: () => void }>()
const listeners = new Set<() => void>()

function notify(): void {
  for (const listener of listeners) {
    listener()
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useNativeChatTranslationPending(sessionId: string | undefined): boolean {
  return useSyncExternalStore(
    subscribe,
    () => sessionId !== undefined && requests.has(sessionId),
    () => false
  )
}

export function cancelNativeChatDraftTranslation(sessionId: string, scope: string): void {
  const request = requests.get(sessionId)
  if (request?.scope === scope) {
    request.cancel()
  }
}

export async function prepareNativeChatTranslation(input: {
  text: string
  scope: string
  sessionId: string
  isCurrent: () => boolean
  canSend: () => boolean
}): Promise<{ text: string; original?: string } | null> {
  const { text, scope, sessionId, isCurrent } = input
  const api = window.api?.nativeChatTranslation
  if (
    !api ||
    !text.trim() ||
    text.trimStart().startsWith('/') ||
    !needsTranslation(text, 'zh-CN', 'en')
  ) {
    return { text }
  }
  if (requests.has(sessionId)) {
    return null
  }
  const id = createNonSecureContextUuid()
  const draft = readNativeChatComposerDraft(scope)
  let cancelled = false
  let issued = false
  const cancel = (): void => {
    cancelled = true
    if (issued) {
      void api
        .cancel(id)
        .catch((error: unknown) =>
          console.error('[chat-translation] Cancel request failed:', error)
        )
    }
  }
  requests.set(sessionId, { scope, cancel })
  notify()
  const unsubscribe = subscribeToNativeChatComposerDraft(scope, () => {
    const current = readNativeChatComposerDraft(scope)
    if (
      current.text !== draft.text ||
      !sameNativeChatComposerDraftDocument(current.document, draft.document) ||
      !sameNativeChatComposerDraftImages(current.images, draft.images) ||
      JSON.stringify(current.pastedTextFiles) !== JSON.stringify(draft.pastedTextFiles)
    ) {
      cancel()
    }
  })
  try {
    const state = await readNativeChatTranslationState()
    if (cancelled || !isCurrent()) {
      return null
    }
    if (!state.outgoing) {
      return { text }
    }
    if (!input.canSend()) {
      throw new Error('会话正在启动。连接后可发送译文。')
    }
    issued = true
    const result = await api.outgoing({ id, text })
    if (cancelled || !isCurrent()) {
      return null
    }
    if (result.state !== 'translated') {
      throw new Error('翻译设置发生变化，草稿已保留。')
    }
    if (result.text.trimStart().startsWith('/')) {
      throw new Error('译文变成了斜杠命令，草稿已保留。')
    }
    return { text: result.text, original: text }
  } catch (error) {
    if (cancelled || !isCurrent()) {
      return null
    }
    throw error
  } finally {
    unsubscribe()
    requests.delete(sessionId)
    notify()
  }
}
