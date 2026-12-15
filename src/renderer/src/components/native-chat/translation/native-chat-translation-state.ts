import { useEffect, useSyncExternalStore } from 'react'
import type { TranslationState } from '../../../../../shared/tavro-tools/chat-translation-contract'

let state: TranslationState | null = null
let pending: Promise<TranslationState> | undefined
let listening = false
const listeners = new Set<() => void>()

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function observeNativeChatTranslationState(next: TranslationState): void {
  state = next
  for (const listener of listeners) {
    listener()
  }
}

export function readNativeChatTranslationState(): Promise<TranslationState> {
  const api = window.api.nativeChatTranslation
  if (!api) {
    return Promise.reject(new Error('聊天翻译仅在本机桌面可用。'))
  }
  if (!listening) {
    listening = true
    api.onChanged(observeNativeChatTranslationState)
  }
  if (state) {
    return Promise.resolve(state)
  }
  return (pending ??= api
    .state()
    .then((initial) => {
      if (!state) {
        observeNativeChatTranslationState(initial)
      }
      return state ?? initial
    })
    .finally(() => {
      pending = undefined
    }))
}

export function useNativeChatTranslationState(enabled = true): TranslationState | null {
  useEffect(() => {
    if (enabled && window.api?.nativeChatTranslation) {
      void readNativeChatTranslationState().catch((error: unknown) => {
        console.error('[chat-translation] Failed to read local settings:', error)
      })
    }
  }, [enabled])
  return useSyncExternalStore(
    subscribe,
    () => (enabled ? state : null),
    () => null
  )
}

export function nativeChatTranslationError(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).replace(
    /^Error invoking remote method '[^']+': Error: /,
    ''
  )
}
