import { QueuedMessageImageCount } from '@/components/native-chat/queue/NativeChatQueuedMessageImageCount'
import type { QueuedMessageDragPresentation } from '@/components/native-chat/queue/NativeChatQueuedMessageRows'
import { useState } from 'react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { AlertCircle, ChevronRight, CornerDownRight, Pencil, Send, Trash2 } from 'lucide-react'
import { NativeChatQueuedMessageReorderMenu } from '@/components/native-chat/queue/NativeChatQueuedMessageReorderMenu'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/class-names'
import { ShortcutKeyCombo } from '@/components/ui/ShortcutKeyCombo'
import { translate } from '@/i18n/i18n'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { agentSessionWriteNoticeText } from '@/components/native-chat/messages/notices/agent-session-write-notice-text'
import { QUEUED_MESSAGE_PAUSED_SEND_FAILED } from '../../../../../shared/agent-session/requests/agent-session-queued-message-wire'
import { isMacPlatform } from '@/components/native-chat/pane/routing/native-chat-shortcut'
import {
  queuedMessageCardLine,
  queuedMessageCardNeedsAttention,
  queuedMessageCardSteers,
  queuedMessageReturnedNotice,
  type QueuedMessageCard
} from '../../../../../shared/agent-session/view/structured-agent-session-queued-cards'
import { NativeChatAgentMessageSenders } from '@/components/native-chat/messages/agent-senders/NativeChatAgentMessageSenders'
import { NativeChatTypedByQueuedLine } from '@/components/native-chat/NativeChatTypedByTag'
import { NativeChatPendingIcon } from '@/components/native-chat/queue/NativeChatPendingIcon'
import type { QueuedMessagesPendingAction } from '@/components/native-chat/queue/use-structured-agent-session-queued-messages'
import { useNativeChatClippedLine } from '@/components/native-chat/queue/use-native-chat-clipped-line'
import {
  QUEUED_ROW_INSET_VAR,
  QUEUED_ROW_TARGET,
  QueuedMessageRowTool
} from '@/components/native-chat/queue/NativeChatQueuedMessageRowTools'
import type { AgentSessionFailureFact } from '../../../../../shared/agent-session/failures/agent-session-failure'
import {
  NativeChatQueuedMessageComposer,
  type QueuedEditAttachTarget
} from '@/components/native-chat/queue/editing/NativeChatQueuedMessageComposer'
import type { QueuedMessageInlineEditor } from '@/components/native-chat/queue/editing/native-chat-queued-edit-session'
import { nativeChatImageLabelCopy } from '@/components/native-chat/media/images/native-chat-image-label'
import {
  NATIVE_CHAT_UNKERNED_CSS,
  nativeChatTextHasUnkernedRun
} from '@/components/native-chat/composer/editor/native-chat-unkerned-runs'

/** The visible caption under the text; the default waiting hold needs none. */
export function queuedMessageCardCaption(
  card: QueuedMessageCard,
  agentName?: string,
  statedFailures: readonly AgentSessionFailureFact[] = [],
  t: Translate = translate
): string | null {
  switch (card.hold) {
    case 'returned': {
      const notice = queuedMessageReturnedNotice(card, agentName, statedFailures)
      if (notice === null) {
        return null
      }
      return notice === 'withdrawn'
        ? t('components.native-chat.queuedMessages.withdrawnHold', 'Stopped before it was sent')
        : agentSessionWriteNoticeText(notice)
    }
    case 'paused':
      // Localize known pause markers; unknown newer-host markers fall back to a plain pause.
      if (card.pausedReason === QUEUED_MESSAGE_PAUSED_SEND_FAILED) {
        // Its Send shows only while the agent is idle; the words match what is on the card.
        return card.waitsForAgent
          ? t(
              'components.native-chat.queuedMessages.pausedSendFailedWaiting',
              "Couldn't send — press Send to retry once the agent finishes."
            )
          : t('components.native-chat.queuedMessages.couldNotSend', "Couldn't send")
      }
      return t('components.native-chat.queuedMessages.paused', 'Paused')
    case 'sending':
      return t('components.native-chat.messageSending', 'Sending…')
    case 'turn':
    case 'queue-paused':
      // Plainly queued; a paused queue's header row carries the why.
      return null
  }
}

/** Steer's or Send's label and tooltip: Steer only into a turn that is running (`queuedMessageCardSteers`). */
export function queuedMessageCardSendNow(
  card: Pick<QueuedMessageCard, 'hold' | 'command'>,
  agentWorking: boolean,
  t: Translate = translate
): {
  /** Steer's ↳, or Send's paper plane. */
  steers: boolean
  label: string
  hint: string
} {
  if (!agentWorking || !queuedMessageCardSteers(card)) {
    return {
      steers: false,
      label: t('components.native-chat.queuedMessages.send', 'Send'),
      hint: t('components.native-chat.queuedMessages.sendHint', 'Send this message now')
    }
  }
  return {
    steers: true,
    label: t('components.native-chat.queuedMessages.steer', 'Steer'),
    hint: t(
      'components.native-chat.queuedMessages.steerHint',
      'Send now, while the agent keeps working'
    )
  }
}

export function NativeChatQueuedMessageCard({
  card,
  ordinal,
  onPreviewOpenChange,
  chatWorktreeId,
  agentName,
  statedFailures,
  showsSteerShortcut,
  agentWorking,
  steerHeld = false,
  pending = null,
  onSteer,
  onDelete,
  onEdit,
  editor,
  editAttachTo,
  editDisabled = false,
  drag
}: {
  card: QueuedMessageCard
  ordinal: number
  onPreviewOpenChange?: (open: boolean, event: Event) => void
  /** The chat's worktree, whose host its sender is found on; null shows the sender unlinked. */
  chatWorktreeId: string | null
  agentName?: string
  statedFailures?: readonly AgentSessionFailureFact[]
  /** Only the head card answers Cmd/Ctrl+Shift+Enter; only it may show the chord. */
  showsSteerShortcut: boolean
  /** The agent is working: a steerable card's action reads Steer, otherwise Send. */
  agentWorking: boolean
  /** The chat reads Stopping: the card waits for the stop (`NativeChatQueuedMessageList`). */
  steerHeld?: boolean
  /** Disable the card during its own action or Clear all; spin only the pressed action. */
  pending?: QueuedMessagesPendingAction | null
  onSteer: () => void
  onDelete: () => void
  /** Absent when the host cannot edit in place: the card then offers no Edit at all. */
  onEdit?: () => void
  /** This card is being edited here: the editor replaces its text and its actions. */
  editor?: QueuedMessageInlineEditor
  /** The chat files added in the editor attach to. */
  editAttachTo?: QueuedEditAttachTarget
  /** Another card in this pane is being edited. */
  editDisabled?: boolean
  drag?: QueuedMessageDragPresentation
}): React.JSX.Element {
  const t = useTranslate()
  const caption = queuedMessageCardCaption(card, agentName, statedFailures, t)
  const line = queuedMessageCardLine(card, nativeChatImageLabelCopy(t))
  const returned = card.state === 'returned'
  const attention = queuedMessageCardNeedsAttention(card)
  const failed = attention && caption !== null
  const sendNow = queuedMessageCardSendNow(card, agentWorking, t)
  const busy = pending !== null
  const isMac = isMacPlatform()
  // Allow inspecting clipped text before acting; another agent may have authored the card.
  const [expanded, setExpanded] = useState(false)
  const [clipped, measureLine] = useNativeChatClippedLine(false)
  const head = ordinal === 1
  const sendLabel = failed
    ? t('components.native-chat.queuedMessages.retry', 'Retry')
    : sendNow.label
  const sender = card.from ? (
    <NativeChatAgentMessageSenders
      from={card.from}
      chatWorktreeId={chatWorktreeId}
      queued
      compact
    />
  ) : card.typedByOther ? (
    <NativeChatTypedByQueuedLine typist={card.typedByOther} />
  ) : null
  if (editor) {
    return (
      // The editor fills the row, so a drop anywhere on the card reaches it.
      <li data-queued-message-id={card.messageId} data-queued-message-state={card.state}>
        <NativeChatQueuedMessageComposer
          editor={editor}
          attachTo={editAttachTo}
          sender={sender}
          images={card.images ? <QueuedMessageImageCount images={card.images} /> : null}
        />
      </li>
    )
  }
  // Nothing acts on a send still on its way: the host holds no card for it yet.
  const actionable = card.hold !== 'sending'
  // The host refuses these edits: a command would become a message, a run the owner's words.
  const editable = actionable && !card.notEditable && onEdit !== undefined
  return (
    <li
      ref={drag?.rowRef}
      style={drag?.rowStyle}
      data-queued-message-id={card.messageId}
      data-queued-message-state={card.state}
      tabIndex={-1}
      className={cn(
        'group/queued relative flex h-(--queued-row-height) items-center gap-1.5 px-1.5 outline-none before:pointer-events-none before:absolute before:inset-x-0 before:top-0 before:border-t before:border-border/70 hover:bg-accent [&_.icon-control]:size-[2rem]',
        // Lit while the chat's composer shows Steer queued: the card that press would send.
        showsSteerShortcut &&
          '[[data-native-chat-root]:has([data-native-chat-steer-preview=steer-queued])_&]:bg-accent'
      )}
    >
      {drag?.insertion ? (
        <span
          aria-hidden
          className={cn(
            'pointer-events-none absolute inset-x-0 h-0.5 bg-primary',
            drag.insertion === 'before' ? 'top-0' : 'bottom-0'
          )}
        />
      ) : null}
      <span className="relative flex h-full min-w-[2rem] shrink-0 items-center justify-center">
        <span
          aria-hidden
          className={cn(
            'inline-flex h-4 min-w-4 items-center justify-center rounded-sm border bg-background px-0.5 text-3xs font-medium tabular-nums',
            head ? 'border-chat-unread/40 text-chat-unread' : 'border-border text-muted-foreground',
            drag?.grip &&
              'group-hover/queued:opacity-0 group-has-[:focus-visible]/queued:opacity-0 [@media(hover:none)]:opacity-0'
          )}
        >
          {ordinal}
        </span>
        {drag?.grip}
      </span>
      <div className="flex min-w-0 flex-1 items-center gap-1.5">
        {sender ? <div className="max-w-[40%] truncate">{sender}</div> : null}
        <p
          ref={measureLine}
          className="min-w-0 flex-1 truncate text-xs text-foreground"
          title={line}
        >
          {line}
        </p>
        {caption ? (
          <span
            className={cn(
              'flex min-w-0 max-w-1/2 items-center gap-1 text-2xs',
              returned || failed ? 'text-destructive' : 'text-muted-foreground'
            )}
            title={caption}
          >
            {attention ? <AlertCircle className="size-3.5 shrink-0" aria-hidden /> : null}
            <span className="truncate">{caption}</span>
          </span>
        ) : null}
      </div>
      <div className={cn('flex shrink-0 items-center gap-px', QUEUED_ROW_INSET_VAR)}>
        {card.images ? (
          <QueuedMessageImageCount
            images={card.images}
            // 1px less after the digit, whose own side bearing already widens the gap to the chevron.
            className={cn(
              'h-6 rounded-md pr-[calc(var(--queued-row-inset)-1px)] pl-(--queued-row-inset)',
              QUEUED_ROW_TARGET
            )}
          />
        ) : null}
        {expanded || clipped || failed ? (
          <QueuedMessageExpandToggle
            expanded={expanded}
            onToggle={setExpanded}
            onPreviewOpenChange={onPreviewOpenChange}
            line={line}
            caption={caption}
          />
        ) : null}
        {/* Every row keeps its own Steer at rest, since each sends that one message. A command never
              steers: its Send shows only while the agent is idle. */}
        {actionable && !card.waitsForAgent ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant={
                  showsSteerShortcut ? 'queued-head-steer' : head || failed ? 'outline' : 'ghost'
                }
                size="xs"
                className="min-h-[24px] min-w-[24px]"
                data-queued-message-send
                aria-label={sendLabel}
                onClick={onSteer}
                disabled={steerHeld || busy}
              >
                <NativeChatPendingIcon pending={pending === 'send'} className={STEER_GLYPH}>
                  {failed && drag?.grip ? (
                    <AlertCircle className={cn(STEER_GLYPH, 'text-destructive')} />
                  ) : sendNow.steers ? (
                    <CornerDownRight className={STEER_GLYPH} />
                  ) : (
                    <Send className={STEER_GLYPH} />
                  )}
                </NativeChatPendingIcon>
                <span className={head || failed ? '@max-[320px]:sr-only' : 'sr-only'}>
                  {sendLabel}
                </span>
              </Button>
            </TooltipTrigger>
            <TooltipContent side="top" sideOffset={4}>
              <span className="flex items-center gap-2">
                <span>{failed ? caption : sendNow.hint}</span>
                {showsSteerShortcut ? (
                  <ShortcutKeyCombo keys={isMac ? ['⌘', '⇧', '⏎'] : ['Ctrl', 'Shift', 'Enter']} />
                ) : null}
              </span>
            </TooltipContent>
          </Tooltip>
        ) : null}
        {actionable ? (
          <div className="flex shrink-0 items-center gap-0.5">
            {editable ? (
              <QueuedMessageRowTool
                label={t('components.native-chat.queuedMessages.editMessage', 'Edit message')}
                disabled={busy || editDisabled}
                onClick={onEdit}
              >
                <Pencil className="size-3.5" />
              </QueuedMessageRowTool>
            ) : null}
            {drag?.reorderMenu ? (
              <NativeChatQueuedMessageReorderMenu
                reorder={drag.reorderMenu}
                onOpenChange={() => {}}
              />
            ) : null}
            <QueuedMessageRowTool
              label={t('components.native-chat.queuedMessages.delete', 'Delete')}
              disabled={busy}
              onClick={onDelete}
            >
              <NativeChatPendingIcon pending={pending === 'delete'} className="size-3.5">
                <Trash2 className="size-3.5" />
              </NativeChatPendingIcon>
            </QueuedMessageRowTool>
          </div>
        ) : null}
      </div>
    </li>
  )
}

// Steer's glyphs start with their own blank edge: pulled in to the icon buttons' inset (from the
// button's 6px), the gap before them matches the row's other gaps.
const STEER_GLYPH = 'size-3 ml-[calc(var(--queued-row-inset)-var(--spacing)*1.5)]'

function QueuedMessageExpandToggle({
  expanded,
  line,
  caption,
  onPreviewOpenChange,
  onToggle
}: {
  expanded: boolean
  line: string
  caption: string | null
  onPreviewOpenChange?: (open: boolean, event: Event) => void
  onToggle: (open: boolean) => void
}): React.JSX.Element {
  const t = useTranslate()
  const label = expanded
    ? t('components.native-chat.queuedMessages.showLess', 'Show less')
    : t('components.native-chat.queuedMessages.showFullMessage', 'Show full message')
  return (
    <Popover open={expanded} onOpenChange={onToggle}>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              className="min-h-[24px] min-w-[24px]"
              aria-label={label}
            >
              <ChevronRight
                className={cn(
                  'size-3.5 transition-transform motion-reduce:transition-none',
                  expanded && 'rotate-90'
                )}
              />
            </Button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={4}>
          {label}
        </TooltipContent>
      </Tooltip>
      <PopoverContent
        side="top"
        data-queued-message-preview=""
        onOpenAutoFocus={(event) => onPreviewOpenChange?.(true, event)}
        onCloseAutoFocus={(event) => onPreviewOpenChange?.(false, event)}
        collisionPadding={8}
        aria-label={t('components.native-chat.queuedMessages.showFullMessage', 'Show full message')}
        className="w-96 max-w-(--radix-popover-content-available-width)"
      >
        <div className="scrollbar-sleek max-h-60 overflow-y-auto p-3">
          <p
            className="select-text whitespace-pre-wrap break-words text-sm"
            style={nativeChatTextHasUnkernedRun(line) ? NATIVE_CHAT_UNKERNED_CSS : undefined}
          >
            {line}
          </p>
          {caption ? <p className="mt-1 text-xs text-muted-foreground">{caption}</p> : null}
        </div>
      </PopoverContent>
    </Popover>
  )
}
