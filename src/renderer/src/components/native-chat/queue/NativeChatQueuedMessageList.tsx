import { NativeChatQueuedMessageRows } from './NativeChatQueuedMessageRows'
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import {
  NativeChatQueuedMessageCard,
  queuedMessageCardCaption
} from './NativeChatQueuedMessageCard'
import { NativeChatQueueHeader } from './NativeChatQueueHeader'
import type { StructuredAgentSessionQueuedMessagesController } from './use-structured-agent-session-queued-messages'
import type { AgentSessionFailureFact } from '../../../../../shared/agent-session/failures/agent-session-failure'
import { nativeChatImageLabelCopy } from '../media/images/native-chat-image-label'
import { refocusAfterQueueAction } from './native-chat-queue-refocus'
import {
  queuedMessageCardLine,
  headSteerableQueuedMessageCard,
  queuedMessageCardNeedsAttention
} from '../../../../../shared/agent-session/view/structured-agent-session-queued-cards'
import type { QueuedEditAttachTarget } from './editing/NativeChatQueuedMessageComposer'
import { invalidateNativeChatDockFit } from '../pane/dock/native-chat-dock-fit'
import { useNativeChatDockFitToken } from '../pane/dock/use-native-chat-dock-fit'

/** Keep host-held drafts outside the transcript until consumed; keep the live region mounted for the first card. */
export function NativeChatQueuedMessageList({
  controller,
  chatWorktreeId,
  agentName,
  statedFailures,
  steerHeld = false,
  focusComposer,
  editAttachTo
}: {
  controller: StructuredAgentSessionQueuedMessagesController
  /** Where a card's sender is opened from; null shows it unlinked. */
  chatWorktreeId: string | null
  agentName?: string
  statedFailures?: readonly AgentSessionFailureFact[]
  /** The chat reads Stopping: no card steers into the turn a Stop is ending. */
  steerHeld?: boolean
  /** Where focus goes once Steer, Delete or a closing edit takes the focused card away. */
  focusComposer?: () => void
  /** The chat files added in a card's editor attach to, as its chat box attaches them. */
  editAttachTo?: QueuedEditAttachTarget
}): React.JSX.Element {
  const t = useTranslate()
  const regionRef = useRef<HTMLDivElement>(null)
  const queueRef = useRef<HTMLDivElement>(null)
  const foldRef = useRef<HTMLButtonElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const { cards, pause } = controller
  const listId = useId()
  const [expanded, setExpanded] = useState(true)
  // The person unfolded a queue the dock had folded for room; that choice wins until the queue empties.
  const [userOpen, setUserOpen] = useState(false)
  // A portaled preview must keep its anchor visible through focus restoration.
  const [rowFocused, setRowFocused] = useState(false)
  const [previewId, setPreviewId] = useState<string | null>(null)
  const listFocused = rowFocused || previewId !== null
  // Collapsing is local to this queue's run: once it empties, the next card shows open.
  if (cards.length === 0 && (!expanded || userOpen || listFocused)) {
    setExpanded(true)
    setUserOpen(false)
    setRowFocused(false)
    setPreviewId(null)
  }
  const editing = controller.editor !== undefined
  // An editor opened elsewhere (Edit on a waiting agent message in the transcript) must be seen;
  // once open, the person may still fold the list.
  const [editSeen, setEditSeen] = useState(editing)
  if (editing !== editSeen) {
    setEditSeen(editing)
    if (editing && !expanded) {
      setExpanded(true)
    }
  }
  const foldForRoom = useNativeChatDockFitToken(regionRef, 'queue') && !userOpen && !editing
  const fitFolded = foldForRoom && !listFocused
  const listShown = expanded && !fitFolded
  const newest = cards.at(-1)
  // Mail first in line is what the shortcut sends, so no card advertises it then.
  const steerableHead =
    controller.queueCapable && !controller.mailLeads ? headSteerableQueuedMessageCard(cards) : null
  // The first attention card that states a failure: an unconfirmed one has no caption and must not hide a later Retry.
  const attentionCaption = listShown
    ? null
    : (cards
        .filter(queuedMessageCardNeedsAttention)
        .map((card) => queuedMessageCardCaption(card, agentName, statedFailures, t))
        .find((caption) => caption !== null) ?? null)
  const newestIsPersons = newest !== undefined && !newest.from
  const shownIds = useRef<ReadonlySet<string> | null>(null)
  // Before paint, so the new card never shows a frame before the scroll.
  useLayoutEffect(() => {
    const appended =
      shownIds.current !== null &&
      shownIds.current.size > 0 &&
      newest !== undefined &&
      !shownIds.current.has(newest.messageId)
    shownIds.current = new Set(cards.map((card) => card.messageId))
    // The list opens on the next card to send; a card the person just queued is shown instead.
    if (appended && newestIsPersons && listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight
    }
  }, [cards, newest, newestIsPersons])
  // A folded list has no box to observe, so its changes ask the dock to re-fit.
  useLayoutEffect(() => {
    if (regionRef.current) {
      invalidateNativeChatDockFit(regionRef.current)
    }
  }, [cards.length, editing, userOpen, expanded])
  // Refocus only if focus stayed on the queue; an active prompt card takes priority over the composer.
  const refocusAfter = (action: Promise<unknown>): void =>
    refocusAfterQueueAction(action, queueRef.current ?? regionRef.current, focusComposer)
  const editingId = controller.editor?.messageId
  const wasEditing = useRef(editingId)
  useEffect(() => {
    const closed = wasEditing.current !== undefined && editingId === undefined
    wasEditing.current = editingId
    if (closed) {
      refocusAfter(Promise.resolve())
    }
  })
  const leaveList = (event: React.FocusEvent): void => {
    if (!event.currentTarget.contains(event.relatedTarget)) {
      setRowFocused(false)
    }
  }
  const changePreview = (messageId: string, open: boolean, event: Event): void => {
    if (open) {
      setPreviewId(messageId)
      return
    }
    // The default return target disappears when the dock folds. Respect focus moved elsewhere.
    if (
      foldForRoom &&
      previewId === messageId &&
      document.activeElement === document.body &&
      foldRef.current
    ) {
      event.preventDefault()
      foldRef.current.focus({ preventScroll: true })
    }
    setPreviewId((id) => (id === messageId ? null : id))
  }
  const toggle = (): void => {
    if (fitFolded) {
      // A list the person folded before the dock did opens too, in one activation.
      setUserOpen(true)
      setExpanded(true)
      return
    }
    // Folding hides the focused row; keep focus on the control that folded it.
    if (expanded && listRef.current?.contains(document.activeElement)) {
      foldRef.current?.focus()
    }
    setExpanded(!expanded)
  }
  const hasQueueContent = cards.length > 0 || Boolean(pause)
  return (
    <div
      ref={regionRef}
      aria-live="polite"
      data-native-chat-queue=""
      data-has-items={hasQueueContent ? '' : undefined}
      data-user-open={userOpen || undefined}
      data-editing={editing || undefined}
      data-list-focus={listFocused || undefined}
      className={cn('relative z-30 shrink-0', hasQueueContent && 'mt-2')}
    >
      {/* A paused queue holding only agent mail, which the transcript draws, still offers Resume. */}
      {hasQueueContent ? (
        <div ref={queueRef} className="shrink-0 px-3 sm:px-4">
          <div className="mx-auto w-full max-w-(--chat-content-max-width) px-2">
            <div
              data-native-chat-queue-tray
              className="@container rounded-t-xl border border-b-0 border-border bg-muted text-xs text-muted-foreground [--queued-row-height:clamp(32px,calc(var(--spacing)*8),34px)]"
            >
              <NativeChatQueueHeader
                foldRef={foldRef}
                count={cards.length}
                preview={
                  !listShown && cards[0]
                    ? queuedMessageCardLine(cards[0], nativeChatImageLabelCopy(t))
                    : ''
                }
                attentionCaption={attentionCaption}
                pause={pause}
                queuePending={controller.queuePending}
                clearCapable={
                  controller.clearCapable &&
                  !editing &&
                  (pause !== null || controller.agentMail.length === 0)
                }
                expanded={listShown}
                listId={listId}
                onToggle={toggle}
                onClearAll={() => refocusAfter(controller.clear())}
                onResume={() => refocusAfter(controller.resume())}
              />
              {cards.length > 0 ? (
                <ul
                  ref={listRef}
                  id={listId}
                  onFocus={(event) => {
                    if (event.target.closest('[data-queued-message-preview]')) {
                      return
                    }
                    const rowText = event.target instanceof HTMLLIElement
                    if (!rowText || !window.matchMedia('(hover: none)').matches) {
                      setRowFocused(!rowText)
                    }
                  }}
                  onBlur={leaveList}
                  // Hidden, not unmounted: an open edit keeps its typing while the list is collapsed.
                  hidden={!expanded}
                  aria-label={t(
                    'components.native-chat.queuedMessages.listLabel',
                    'Queued messages'
                  )}
                  className={cn(
                    'scrollbar-sleek overflow-x-hidden overflow-y-auto overscroll-contain',
                    editing ? 'max-h-72' : 'max-h-[calc(var(--queued-row-height)*3)]',
                    // Folded for room unless the person opened it, is editing, or has focus in it.
                    '[[data-native-chat-dock-fit~=queue]_[data-native-chat-queue]:not([data-user-open],[data-editing],[data-list-focus])_&]:hidden'
                  )}
                >
                  <NativeChatQueuedMessageRows
                    cards={cards}
                    reorder={controller.editor ? undefined : controller.reorder}
                    renderCard={(card, index, drag) => (
                      <NativeChatQueuedMessageCard
                        key={card.messageId}
                        card={card}
                        ordinal={index + 1}
                        onPreviewOpenChange={(open, event) =>
                          changePreview(card.messageId, open, event)
                        }
                        drag={drag}
                        chatWorktreeId={chatWorktreeId}
                        agentName={agentName}
                        statedFailures={statedFailures}
                        showsSteerShortcut={card === steerableHead}
                        agentWorking={controller.isWorking}
                        steerHeld={steerHeld}
                        pending={controller.pending(card.messageId)}
                        onSteer={() => refocusAfter(controller.steer(card.messageId))}
                        onDelete={() => refocusAfter(controller.remove(card.messageId))}
                        onEdit={
                          controller.editCapable
                            ? () => void controller.edit(card.messageId)
                            : undefined
                        }
                        editor={
                          controller.editor?.messageId === card.messageId
                            ? controller.editor
                            : undefined
                        }
                        editAttachTo={editAttachTo}
                        editDisabled={controller.editor !== undefined}
                      />
                    )}
                  />
                </ul>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
