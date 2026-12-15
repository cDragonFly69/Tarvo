import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { BotItemWorkers } from './BotItemWorkers'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { useLatestHandler } from '@/lib/use-latest-handler'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { selectFocusedTab } from '@/lib/focused-chat-workers'
import { folderWorkspaceKey } from '../../../../../shared/workspace/identity/workspace-scope'
import { runtimeTargetEnvironmentId } from '@/runtime/rpc/targets/runtime-client-target'
import type { Bot } from '../../../../../shared/bot-types'
import type { BotItem, BotItemStatus } from '../../../../../shared/bots/bot-items'
import { useBotItemQuestionSteps } from './use-bot-item-question-steps'
import type { BotItemHeldAnswer } from '../../../../../shared/bots/bot-item-held-answers'
import { NativeChatJumpToLatest } from '../../native-chat/viewport/scroll/NativeChatJumpToLatest'
import { NativeChatPaneFileDropSurface } from '../../native-chat/attachments/intake/NativeChatPaneFileDropSurface'
import {
  NativeChatMarkdownImageOwnerContext,
  type NativeChatMarkdownImageOwner
} from '../../native-chat/media/images/native-chat-markdown-image-owner'
import { NativeChatTextAttachmentScope } from '../../native-chat/media/text/NativeChatTextAttachments'
import { botErrorMessage } from '../bot-presentation'
import { useBotTranscriptFollow } from '../use-bot-transcript-follow'
import { useBotGroupFileContexts } from '../BotGroupTranscriptOwner'
import { LinkActionPopover } from '@/components/link-actions/LinkActionPopover'
import { NativeChatFileLinkExistenceContext } from '../../native-chat/links/actions/native-chat-file-link-existence'
import { NativeChatLinkClickContext } from '../../native-chat/links/actions/native-chat-link-click-context'
import { NativeChatLinkPeekProvider } from '../../native-chat/links/previews/native-chat-link-peek-context'
import { useNativeChatLinkActions } from '../../native-chat/links/actions/use-native-chat-link-actions'
import { BotItemActivityList } from './BotItemActivityList'
import { useBotItemStatusNotes } from './BotItemStatusNoteDialog'
import { BotItemAcceptanceSummary } from './BotItemAcceptanceSummary'
import { BotItemCommentBox, type BotItemCommentBoxHandle } from './BotItemCommentBox'
import { NativeChatSelectionQuote } from '../../native-chat/selection-quotes/NativeChatSelectionQuote'
import { revealBotItemComment } from './bot-item-comment-reveal'
import { BotItemHeader } from './BotItemHeader'
import { setBotItemsStatus } from './use-bot-items'
import { useBotItemSnoozing } from './BotItemSnooze'
import { useBotItemView, type BotItemViewRead } from './use-bot-item-view'
import { useBotItemPendingComments } from './use-bot-item-pending-comments'
import { BotItemsReadFailed } from './BotItemsReadFailed'
import { BotItemLoading } from './BotItemLoading'
import { BotItemCloseNote } from './BotItemCloseNote'

const NO_FOLDERS: never[] = []

export function BotItemView({
  bot,
  uid,
  listed,
  takeFocus,
  commentRef,
  onShown,
  onLoading,
  onGone
}: {
  bot: Bot
  uid: string
  listed?: BotItem
  commentRef?: React.RefObject<BotItemCommentBoxHandle | null>
  /** Whether the item should take focus as it shows (nothing else in the pane holds it). */
  takeFocus?: () => boolean
  /** Called once, when the item first shows. */
  onShown?: (item: BotItem) => void
  onLoading?: () => (() => void) | undefined
  onGone?: (uid: string) => void
}): React.JSX.Element {
  const view = useBotItemView(bot, uid, listed)
  const { deleted, item } = view
  useEffect(() => {
    if (deleted) {
      onGone?.(uid)
    }
  }, [deleted, onGone, uid])
  // Once per mount (the view is keyed by item), and once under a replayed effect too.
  const told = useRef(false)
  useEffect(() => {
    if (item && !told.current) {
      told.current = true
      onShown?.(item)
    }
    return !item && !view.failed && !deleted ? onLoading?.() : undefined
  }, [item, onShown, view.failed, deleted, onLoading])
  if (!item) {
    return (
      <BotItemUnread takeFocus={takeFocus} failed={view.failed} deleted={deleted}>
        {deleted ? <BotItemDeletedNotice /> : null}
        {view.failed ? <BotItemsReadFailed onRetry={view.retry} /> : null}
        {!view.failed && !deleted ? <BotItemLoading /> : null}
      </BotItemUnread>
    )
  }
  return (
    <BotItemBody
      bot={bot}
      view={view}
      item={item}
      notice={deleted ? <BotItemDeletedNotice /> : null}
      deleted={deleted}
      takeFocus={takeFocus}
      commentRef={commentRef}
    />
  )
}

function BotItemUnread({
  takeFocus,
  failed,
  deleted,
  children
}: {
  takeFocus?: () => boolean
  failed: boolean
  deleted: boolean
  children: React.ReactNode
}): React.JSX.Element {
  const pane = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    if (takeFocus?.()) {
      pane.current?.focus({ preventScroll: true })
    }
  }, [takeFocus, failed, deleted])
  return (
    <div
      ref={pane}
      tabIndex={-1}
      data-bot-item-focus-home=""
      className="flex min-h-0 flex-1 flex-col outline-none"
    >
      {children}
    </div>
  )
}

export function BotItemDeletedNotice(): React.JSX.Element {
  const t = useTranslate()
  return (
    <p role="status" className="px-2 py-1.5 text-xs text-muted-foreground">
      {t('bots.items.view.deleted', 'This item was deleted.')}
    </p>
  )
}

/** The open item, from a read the caller owns. */
export function BotItemBody({
  bot,
  view,
  item,
  notice,
  deleted = false,
  takeFocus,
  commentRef
}: {
  bot: Bot
  view: BotItemViewRead
  item: BotItem
  notice?: React.ReactNode
  /** Gone from the host: shown as last read, with no status or comment. */
  deleted?: boolean
  takeFocus?: () => boolean
  /** Where the comment box's handle goes, for the pane's type-to-focus. */
  commentRef?: React.RefObject<BotItemCommentBoxHandle | null>
}): React.JSX.Element {
  const t = useTranslate()
  const snoozing = useBotItemSnoozing(bot)
  const pane = useRef<HTMLDivElement | null>(null)
  const ownComment = useRef<BotItemCommentBoxHandle | null>(null)
  const comment = commentRef ?? ownComment
  // Shown on open or a step: typing then reaches the comment box without a click. Deleted, its comment box
  // goes, and focus it held comes here.
  useEffect(() => {
    if (takeFocus?.()) {
      pane.current?.focus({ preventScroll: true })
    }
  }, [takeFocus, deleted])
  const chatTitle =
    item.chat.kind === 'home'
      ? t('bots.items.homeChat', 'Home Chat')
      : (item.chat.title ?? t('bots.items.chatFallback', 'Chat'))
  const setStatus = (to: BotItemStatus, reason?: string): void =>
    void setBotItemsStatus(bot, [item.uid], to, reason).catch((error: unknown) =>
      toast.error(botErrorMessage(error))
    )
  const notes = useBotItemStatusNotes((_items, to, note) => setStatus(to, note))
  const [tab, setTab] = useState('activity')
  const comments = tab === 'comments'
  const pending = useBotItemPendingComments(bot, item.uid, view.events)
  // The header and comment box paint first; the Activity, the costly part, renders right after.
  const activityMounted = useDeferredValue(true, false)
  const count =
    view.events.filter((event) => event.kind === 'commented').length + pending.shown.length
  const { scrollRef, contentRef, scrollerProps, showJump, jumpToLatest, leaveEnd } =
    useBotTranscriptFollow({
      itemCount: view.events.length + pending.shown.length,
      isWorking: false,
      isVisible: comments,
      preserveReaderOnViewportResize: true
    })
  // From the comment box or a quick reply: shown at once, then sent to the host.
  const sendComment: Parameters<typeof useBotItemQuestionSteps>[3] = (
    text,
    paths = [],
    ...rest
  ) => {
    pending.send(text, paths, view.events.at(-1)?.id ?? item.lastEventId, ...rest)
    setTab('comments')
    jumpToLatest()
  }
  const sendLatest = useLatestHandler(sendComment)
  // Comment and description links open as in chat, from the bot's folder; the panel has no tab of
  // its own, so opens place beside the bot workspace's focused tab, as a click in that chat would.
  const sourceTabId = useAppStore(
    (state) => selectFocusedTab(state, folderWorkspaceKey(bot.folderWorkspaceId))?.id ?? ''
  )
  const fileContext = useBotGroupFileContexts(NO_FOLDERS, bot, sourceTabId).get(bot.id)
  const runtimeContext = fileContext?.runtimeContext
  const attachTo = useMemo(
    () =>
      runtimeContext?.worktreeId
        ? {
            worktreeId: runtimeContext.worktreeId,
            runtimeEnvironmentId: runtimeTargetEnvironmentId(runtimeContext.target)
          }
        : null,
    [runtimeContext]
  )
  const imageOwner = useMemo(
    (): NativeChatMarkdownImageOwner => ({
      fileLinkContext: fileContext?.fileLinkContext ?? null,
      runtimeContext: runtimeContext ?? null,
      isVisible: true
    }),
    [fileContext?.fileLinkContext, runtimeContext]
  )
  // `waitingLine`: the question the comment box names, until a reply is on its way.
  const { steps, sent, quick, fromBox, answerNone, answerWaiting, waitingLine, replyMark } =
    useBotItemQuestionSteps(bot, item, view.events, sendLatest, pending.shown, view.eventsRead)
  const quickReplies = useMemo(
    () =>
      deleted
        ? undefined
        : {
            send: quick,
            edit: (text: string) => {
              answerWaiting()
              comment.current?.fill(text)
            },
            restore: (answer: BotItemHeldAnswer, plain?: boolean) => {
              // A comment of its own answers no line, whatever the box names next.
              const bind = plain ? answerNone : answerWaiting
              bind()
              return comment.current?.restore(answer, plain) ?? false
            },
            type: () => {
              answerWaiting()
              comment.current?.answer()
            },
            steps,
            sent
          },
    [deleted, comment, quick, answerNone, answerWaiting, steps, sent]
  )
  // The waiting question's comment, with its words and quick replies, is read even when it is older
  // than the loaded page (later comments can push it back): earlier pages load until it shows.
  const questionId = item.waitingAsk ?? item.question?.eventId
  const questionUnread =
    view.eventsRead &&
    questionId !== undefined &&
    !view.events.some((event) => event.id === questionId)
  const { hasEarlier, loadEarlier } = view
  const earliest = view.events[0]?.id
  useEffect(() => {
    if (questionUnread && hasEarlier) {
      loadEarlier()
    }
  }, [questionUnread, hasEarlier, earliest, loadEarlier])
  const waitingOn = waitingLine ? { ...waitingLine, asker: item.owner.name ?? bot.name } : null
  const links = useNativeChatLinkActions(fileContext?.fileLinkContext ?? null, pane, {
    sessionId: null,
    isVisible: true
  })
  return (
    <div
      ref={pane}
      // Clicking the item's text focuses the pane, so typing after it still reaches the box.
      tabIndex={-1}
      data-bot-item-focus-home=""
      className="flex min-h-0 flex-1 flex-col outline-none"
    >
      {notice}
      {view.failed ? <BotItemsReadFailed onRetry={view.retry} /> : null}
      {/* Pasted-text and file pills open their preview from the bot's host; files drop anywhere here. */}
      <NativeChatMarkdownImageOwnerContext value={imageOwner}>
        <NativeChatTextAttachmentScope enabled>
          {/* A size container: the comment box caps its height to a share of this pane's (`cqh`). */}
          <NativeChatPaneFileDropSurface className="flex min-h-0 min-w-0 flex-1 flex-col [container-type:size]">
            {/* Links in the text and the header chips find their repo from the bot's folder on its own host. */}
            <NativeChatLinkPeekProvider
              fileLinkContext={fileContext?.fileLinkContext ?? null}
              hostId={bot.hostId}
            >
              <NativeChatFileLinkExistenceContext value={fileContext?.existence ?? null}>
                <NativeChatLinkClickContext value={links.onLinkClick}>
                  <div className="relative flex min-h-0 flex-1 flex-col">
                    <div
                      ref={scrollRef}
                      {...scrollerProps}
                      className="scrollbar-sleek min-h-0 flex-1 overflow-y-auto [overflow-anchor:none]"
                    >
                      <BotItemHeader
                        bot={bot}
                        item={item}
                        chatTitle={chatTitle}
                        deleted={deleted}
                        onStatus={(to) => notes.move([item], to)}
                        snoozing={snoozing}
                        scrollRef={scrollRef}
                      />
                      <div ref={contentRef} className="flex min-w-0 flex-col gap-3 px-5 pt-1">
                        <BotItemWorkers bot={bot} item={item} chat={chatTitle} />
                        <BotItemAcceptanceSummary
                          title={item.title}
                          description={item.description}
                          doneMeans={item.doneMeans}
                          // Opening the description above the Activity must not follow it to the end.
                          onToggle={leaveEnd}
                        />
                        {item.status === 'canceled' || item.status === 'done' ? (
                          <BotItemCloseNote item={item} />
                        ) : null}
                        <Tabs
                          value={tab}
                          onValueChange={(value) => {
                            setTab(value)
                            if (value === 'activity' && scrollRef.current) {
                              scrollRef.current.scrollTop = 0
                            }
                          }}
                        >
                          <TabsList variant="line" className="w-full justify-start">
                            <TabsTrigger value="activity" className="flex-none">
                              {t('bots.items.view.activity', 'Activity')}
                            </TabsTrigger>
                            <TabsTrigger value="comments" className="flex-none">
                              {t('bots.items.view.comments', 'Comments')}
                              {view.eventsRead && (
                                <span className="text-xs font-normal text-muted-foreground">
                                  {count}
                                  {view.hasEarlier ? '+' : ''}
                                </span>
                              )}
                            </TabsTrigger>
                          </TabsList>
                          <TabsContent value={tab}>
                            <div className="flex min-w-0 flex-col gap-2 pb-3">
                              {view.hasEarlier ? (
                                <Button
                                  variant="ghost"
                                  size="xs"
                                  className={comments ? '' : 'order-last'}
                                  onClick={view.loadEarlier}
                                >
                                  {t('bots.items.view.showEarlier', 'Show earlier')}
                                </Button>
                              ) : null}
                              {/* From the list's row, the Activity shows once read: never a false "No comments". */}
                              {view.eventsRead && activityMounted ? (
                                <BotItemActivityList
                                  bot={bot}
                                  item={item}
                                  events={view.events}
                                  commentsOnly={comments}
                                  pending={pending}
                                  quickReplies={quickReplies}
                                />
                              ) : null}
                            </div>
                          </TabsContent>
                        </Tabs>
                      </div>
                    </div>
                    {/* A soft edge over the comment box: activity scrolling under it reads as more below. */}
                    <div
                      aria-hidden
                      className="pointer-events-none absolute inset-x-0 bottom-0 h-4 bg-linear-to-b from-transparent to-background"
                    />
                    <NativeChatJumpToLatest visible={comments && showJump} onJump={jumpToLatest} />
                  </div>
                </NativeChatLinkClickContext>
              </NativeChatFileLinkExistenceContext>
            </NativeChatLinkPeekProvider>
            <LinkActionPopover request={links.linkActionRequest} onClose={links.closeLinkActions} />
            <NativeChatSelectionQuote rootRef={pane} composerRef={comment} enabled={!deleted} />
            {!deleted && (
              <BotItemCommentBox
                ref={comment}
                bot={bot}
                item={item}
                attachTo={attachTo}
                question={waitingOn}
                replyMark={replyMark}
                onShowQuestion={(eventId) =>
                  revealBotItemComment(scrollRef.current, eventId, 'flash')
                }
                onSend={fromBox}
              />
            )}
          </NativeChatPaneFileDropSurface>
        </NativeChatTextAttachmentScope>
      </NativeChatMarkdownImageOwnerContext>
      {notes.dialog}
      {snoozing.dialog}
    </div>
  )
}
