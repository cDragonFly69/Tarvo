import { useEffect, useSyncExternalStore } from 'react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { createNonSecureContextUuid } from '../../../../../shared/identifiers/non-secure-context-uuid'
import type {
  IncomingTranslationRequest,
  TranslationResult
} from '../../../../../shared/tavro-tools/chat-translation-contract'
import {
  nativeChatTranslationError,
  useNativeChatTranslationState
} from './native-chat-translation-state'

type Reply = Omit<IncomingTranslationRequest, 'id' | 'manual'>
type ReplyTranslation = { manual: boolean } & (
  | (TranslationResult & { original?: boolean })
  | { state: 'pending' }
  | { state: 'failed'; error: string }
)
const entries = new Map<string, ReplyTranslation>()
const listeners = new Set<() => void>()
const MAX_RECENT_REPLIES = 256

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function publish(key: string, value: ReplyTranslation): void {
  entries.set(key, value)
  if (entries.size > MAX_RECENT_REPLIES) {
    for (const [id, entry] of entries) {
      if (id !== key && entry.state !== 'pending') {
        entries.delete(id)
        break
      }
    }
  }
  for (const listener of listeners) {
    listener()
  }
}

async function requestTranslation(key: string, reply: Reply, manual: boolean): Promise<void> {
  const api = window.api?.nativeChatTranslation
  if (!api || entries.get(key)?.state === 'pending') {
    return
  }
  publish(key, { state: 'pending', manual })
  try {
    const result = await api.incoming({
      ...reply,
      id: createNonSecureContextUuid(),
      ...(manual ? { manual: true } : {})
    })
    publish(key, { ...result, manual })
  } catch (error) {
    publish(key, { state: 'failed', error: nativeChatTranslationError(error), manual })
  }
}

export function useNativeChatReplyTranslation(reply: Reply | null, latest: boolean) {
  const t = useTranslate()
  const state = useNativeChatTranslationState(!!reply)
  const key =
    reply && state
      ? JSON.stringify([reply.sessionId, reply.itemId, reply.revision, state.revision])
      : null
  const entry = useSyncExternalStore(
    subscribe,
    () => (key ? entries.get(key) : undefined),
    () => undefined
  )
  const automatic = state?.incoming === true
  const result = automatic || entry?.manual ? entry : undefined

  useEffect(() => {
    if (reply && key && automatic && latest && !entries.has(key)) {
      void requestTranslation(key, reply, false)
    }
  }, [automatic, key, latest, reply])

  if (!key || !reply) {
    return null
  }
  const pending = result?.state === 'pending'
  const translated = result?.state === 'translated' ? result : null
  const text = translated && !translated.original ? translated.text : undefined
  const skipped = result?.state === 'skipped' && result.manual
  const error =
    result?.state === 'failed'
      ? result.error
      : result?.state === 'not-completed' && result.manual
        ? t('chatTranslation.notCompleted', 'Only complete, successful replies can be translated.')
        : null
  const label = pending
    ? t('chatTranslation.translating', 'Translating…')
    : error
      ? t('chatTranslation.retry', 'Retry translation')
      : translated
        ? translated.original
          ? t('chatTranslation.showTranslation', 'Show translation')
          : t('chatTranslation.showOriginal', 'Show original')
        : t('chatTranslation.translateReply', 'Translate reply')

  const activate = (): void => {
    if (translated) {
      publish(key, { ...translated, manual: true, original: !translated.original })
    } else {
      void requestTranslation(key, reply, true)
    }
  }

  return {
    text,
    pending,
    action: (
      <Button
        type="button"
        size="icon-xs"
        variant="ghost"
        aria-label={label}
        title={label}
        aria-pressed={translated ? !!translated.original : undefined}
        aria-busy={pending}
        disabled={pending || skipped}
        onClick={activate}
      >
        <span
          className={translated?.original ? 'text-chat-foreground' : 'text-chat-foreground-faint'}
        >
          译
        </span>
      </Button>
    ),
    status:
      pending || skipped || error ? (
        <div
          data-native-chat-find-skip=""
          role="status"
          className={cn(
            'mt-1 flex flex-wrap items-center gap-1 text-xs text-chat-foreground-faint',
            error && 'text-destructive'
          )}
        >
          {error ? (
            <>
              <span className="min-w-0 break-words">{error}</span>
              <Button type="button" variant="link" size="xs" onClick={activate}>
                {label}
              </Button>
            </>
          ) : skipped ? (
            t('chatTranslation.noTranslationNeeded', 'No translation needed.')
          ) : (
            <span className="motion-safe:shimmer shimmer-steps-12">{label}</span>
          )}
        </div>
      ) : null
  }
}
