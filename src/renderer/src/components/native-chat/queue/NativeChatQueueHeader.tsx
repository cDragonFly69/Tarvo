import type { Ref } from 'react'
import { AlertCircle, ChevronRight, Play, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import type { QueuedMessagesPendingAction } from './use-structured-agent-session-queued-messages'
import { NativeChatPendingIcon } from './NativeChatPendingIcon'

export function NativeChatQueueHeader({
  foldRef,
  count,
  preview,
  attentionCaption,
  pause,
  queuePending,
  clearCapable,
  expanded,
  listId,
  onToggle,
  onClearAll,
  onResume
}: {
  foldRef: Ref<HTMLButtonElement>
  count: number
  preview: string
  attentionCaption: string | null
  pause: { reason: string } | null
  queuePending: QueuedMessagesPendingAction | null
  clearCapable: boolean
  expanded: boolean
  listId: string
  onToggle: () => void
  onClearAll: () => void
  onResume: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const state = pause
    ? t('components.native-chat.queuedMessages.paused', 'Paused')
    : t('components.native-chat.queuedMessages.queued', 'Queued')
  const countLabel = t('components.native-chat.queuedMessages.queuedCount', '{{count}} queued', {
    count,
    defaultValue_one: '{{count}} queued'
  })
  return (
    <div
      data-native-chat-dock-pinned
      className="flex h-6.5 min-h-6 items-center gap-1 px-1.5 text-2xs"
    >
      {count === 0 ? (
        // Only agent mail is waiting, drawn in the transcript: nothing to fold here.
        <span className="flex h-6 min-w-0 flex-1 items-center px-1.5 font-medium text-foreground">
          <span className="truncate">{state}</span>
        </span>
      ) : (
        <button
          ref={foldRef}
          type="button"
          className="flex h-full min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded-md px-1 text-left outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          aria-expanded={expanded}
          aria-controls={listId}
          onClick={onToggle}
        >
          <ChevronRight
            className={cn(
              'size-3.5 shrink-0 transition-transform motion-reduce:transition-none',
              expanded && 'rotate-90'
            )}
            aria-hidden
          />
          <span className="shrink-0 font-medium" aria-hidden={!pause}>
            {state}
          </span>
          <span
            aria-hidden
            className="inline-flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full border border-border bg-background px-1 text-3xs font-semibold text-foreground tabular-nums"
          >
            {count}
          </span>
          <span className="sr-only">{countLabel}</span>
          {attentionCaption ? (
            <span className="flex min-w-0 items-center gap-1 text-destructive">
              <AlertCircle className="size-3.5 shrink-0" aria-hidden />
              <span className="truncate">{attentionCaption}</span>
            </span>
          ) : null}
          {!expanded && preview ? (
            <span className="min-w-0 flex-1 truncate" title={preview}>
              {preview}
            </span>
          ) : null}
        </button>
      )}
      {clearCapable || pause || queuePending === 'clear' ? (
        <Button
          type="button"
          variant="chat-tool"
          size="xs"
          disabled={!clearCapable || queuePending !== null}
          onClick={onClearAll}
        >
          <NativeChatPendingIcon pending={queuePending === 'clear'} className="size-3">
            <Trash2 className="size-3" />
          </NativeChatPendingIcon>
          {t('components.native-chat.queuedMessages.clearAll', 'Clear all')}
        </Button>
      ) : null}
      {pause ? (
        <Button
          type="button"
          variant="default"
          size="xs"
          disabled={queuePending !== null}
          onClick={onResume}
        >
          <NativeChatPendingIcon pending={queuePending === 'resume'} className="size-3">
            <Play className="size-3" />
          </NativeChatPendingIcon>
          {t('components.native-chat.queuedMessages.resume', 'Resume')}
        </Button>
      ) : null}
    </div>
  )
}
