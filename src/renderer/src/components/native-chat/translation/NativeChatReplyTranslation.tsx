import { useEffect, useSyncExternalStore } from 'react'
import { ChevronRight, Languages } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { createNonSecureContextUuid } from '../../../../../shared/identifiers/non-secure-context-uuid'
import type {
  IncomingTranslationRequest,
  TranslationResult
} from '../../../../../shared/tavro-tools/chat-translation-contract'
import { NativeChatMarkdown } from '../markdown/NativeChatMarkdown'
import { useNativeChatDisclosure } from '../messages/disclosure/native-chat-disclosure-store'
import {
  nativeChatTranslationError,
  useNativeChatTranslationState
} from './native-chat-translation-state'

type ReplyTranslation =
  | TranslationResult
  | { state: 'pending'; text: string }
  | { state: 'failed'; error: string }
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

function requestTranslation(key: string, request: Omit<IncomingTranslationRequest, 'id'>): void {
  const api = window.api?.nativeChatTranslation
  const prior = entries.get(key)
  if (!api || (prior && prior.state !== 'failed')) {
    return
  }
  const id = createNonSecureContextUuid()
  publish(key, { state: 'pending', text: '' })
  const release = api.onProgress((update) => {
    if (update.id === id) {
      publish(key, { state: 'pending', text: update.text })
    }
  })
  void api
    .incoming({ ...request, id })
    .then(
      (result) => publish(key, result),
      (error: unknown) =>
        publish(key, { state: 'failed', error: nativeChatTranslationError(error) })
    )
    .finally(release)
}

export function NativeChatReplyTranslation({
  sessionId,
  itemId,
  revision,
  automatic
}: Omit<IncomingTranslationRequest, 'id'> & { automatic: boolean }) {
  const t = useTranslate()
  const state = useNativeChatTranslationState()
  const key = JSON.stringify([sessionId, itemId, revision, state?.revision ?? 0])
  const result = useSyncExternalStore(
    subscribe,
    () => entries.get(key),
    () => undefined
  )
  const { open, setOpen } = useNativeChatDisclosure(
    `reply-translation:${sessionId}:${itemId}`,
    true
  )
  const enabled = state?.incoming === true

  useEffect(() => {
    if (enabled && automatic && !entries.has(key)) {
      requestTranslation(key, { itemId, sessionId, revision })
    }
  }, [automatic, enabled, itemId, key, revision, sessionId])

  if (!enabled || result?.state === 'skipped' || result?.state === 'not-completed') {
    return null
  }
  if (!result || result.state === 'failed') {
    if (!result && automatic) {
      return null
    }
    return (
      <div className="flex flex-wrap items-center gap-1 text-xs text-chat-foreground-faint">
        <Button
          variant="ghost"
          size="xs"
          onClick={() => requestTranslation(key, { itemId, sessionId, revision })}
        >
          <Languages className="size-3.5" aria-hidden />
          {result
            ? t('chatTranslation.retry', 'Retry translation')
            : t('chatTranslation.translateReply', 'Translate reply')}
        </Button>
        {result ? <span role="status">{result.error}</span> : null}
      </div>
    )
  }
  return (
    <div className="mt-1 text-xs text-chat-foreground-faint">
      <Button variant="ghost" size="xs" aria-expanded={open} onClick={() => setOpen(!open)}>
        <ChevronRight className={open ? 'size-3.5 rotate-90' : 'size-3.5'} aria-hidden />
        {result.state === 'pending'
          ? t('chatTranslation.translating', 'Translating…')
          : t('chatTranslation.translation', 'Translation')}
      </Button>
      {open && result.text ? (
        <div className="border-l border-border pl-2 text-sm text-chat-foreground">
          {result.state === 'translated' ? (
            <NativeChatMarkdown
              rowKey={`translation:${itemId}`}
              content={result.text}
              variant="document"
            />
          ) : (
            <p className="whitespace-pre-wrap break-words">{result.text}</p>
          )}
        </div>
      ) : null}
    </div>
  )
}
