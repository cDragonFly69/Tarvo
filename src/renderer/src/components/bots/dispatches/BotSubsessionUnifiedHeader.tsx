import { useMemo, useState, type ReactNode } from 'react'
import { ChevronLeft, Ellipsis, PanelRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useCompactTopBar } from '../../tab-bar/workspace-bar/use-compact-top-bar'
import { useTranslate } from '@/i18n/use-translate'
import { openBotHomeTab } from '@/lib/bot-catalog'
import { workerKeepOpenLabel } from '@/runtime/agent-orchestration/worker-auto-close'
import type { Bot } from '../../../../../shared/bot-types'
import type { WorkerHandover } from '../../../../../shared/workers/worker-handover'
import type { WorkerAutoCloseState } from '../../../../../shared/orchestration/workers/worker-auto-close'
import { BannerLiveRegion } from '../../terminal-pane/appearance/pane-top-banner/PaneTopWarningBanner'
import type { SubsessionClosedOutcome } from './subsession-closed-model'
import { workerAutoCloseCopy } from '../../terminal-pane/worker-lifetime/worker-auto-close-banner'
import { useNativeChatWorkerAutoClose } from '../../native-chat/worker-lifetime/NativeChatWorkerAutoCloseBanner'
import type { NativeChatStructuredViewProps } from '../../native-chat/native-chat-view-types'
import { openBotHomePanelFromSidebar } from '../BotRow'
import {
  openBotDispatchItemDetail,
  setBotSubsessionReturnOrigin,
  useBotSubsessionReturnOrigin,
  type BotReturnOrigin
} from './bot-dispatch-navigation'
import { useBotChatTree } from '../use-bot-chat-tree'
import { WorkerHandoverBanner } from '../WorkerHandoverBanner'
import { workerHandoverOpener } from '../worker-handover-open'
import { subsessionWorkerHandover } from './subsession-handover'
import './bot-subsession-header.css'

export function SubsessionLifecyclePill({
  state,
  nowMs,
  environmentId,
  onKeepOpen
}: {
  state: WorkerAutoCloseState | null
  nowMs: number
  environmentId: string | null
  onKeepOpen: () => void
}): React.JSX.Element | null {
  const t = useTranslate()
  if (!state) {
    return null
  }
  if (state.kept) {
    return (
      <span
        data-bot-subsession-lifecycle="kept"
        className="inline-flex h-6 min-w-0 shrink items-center gap-1 rounded-full border border-subsession-pill-border bg-subsession-pill-background px-2 text-2xs font-medium text-subsession-pill-foreground"
      >
        <span
          data-bot-subsession-status-dot="kept"
          className="size-1.5 shrink-0 rounded-full bg-subsession-status-kept"
          aria-hidden="true"
        />
        <span className="truncate">
          {t('components.orchestration.workerAutoClose.keptOpen', 'Kept open')}
        </span>
      </span>
    )
  }
  const copy = workerAutoCloseCopy(state, nowMs, t, environmentId)
  const keepOpenLabel = workerKeepOpenLabel(t)
  if (state.closesAt === null) {
    return (
      <span
        data-bot-subsession-lifecycle="running"
        className="inline-flex h-6 min-w-0 shrink items-center gap-1 rounded-full border border-subsession-pill-border bg-subsession-pill-background px-2 text-2xs font-medium text-subsession-pill-foreground @max-[520px]:gap-0.5"
      >
        <BannerLiveRegion announcement={copy.announcement} />
        <span
          data-bot-subsession-status-dot="running"
          className="size-1.5 shrink-0 rounded-full bg-subsession-status-running motion-safe:animate-pulse"
          aria-hidden="true"
        />
        <span className="min-w-0 truncate">{copy.title}</span>
        <button
          type="button"
          data-worker-keep-open=""
          onClick={onKeepOpen}
          className="h-5 shrink-0 rounded-full px-1.5 text-2xs font-semibold text-subsession-pill-action-foreground transition-colors hover:bg-subsession-pill-action-hover-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {keepOpenLabel}
        </button>
      </span>
    )
  }
  return (
    <span
      data-bot-subsession-lifecycle="closing"
      className="inline-flex h-6 min-w-0 shrink items-center gap-1 rounded-full border border-subsession-pill-border bg-subsession-pill-background px-2 text-2xs font-medium text-subsession-pill-foreground @max-[520px]:gap-0.5"
    >
      <BannerLiveRegion announcement={copy.announcement} />
      <span
        data-bot-subsession-status-dot="closing"
        className="size-1.5 shrink-0 rounded-full bg-subsession-status-closing"
        aria-hidden="true"
      />
      <span className="min-w-0 truncate">{copy.title}</span>
      <button
        type="button"
        data-worker-keep-open=""
        onClick={onKeepOpen}
        className="h-5 shrink-0 rounded-full px-1.5 text-2xs font-semibold text-subsession-pill-action-foreground transition-colors hover:bg-subsession-pill-action-hover-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {keepOpenLabel}
      </button>
    </span>
  )
}

export function SubsessionClosedPill({
  outcome
}: {
  outcome: SubsessionClosedOutcome
}): React.JSX.Element {
  const t = useTranslate()
  const label =
    outcome === 'completed'
      ? t('bots.dispatches.closed.statusCompleted', 'Completed')
      : outcome === 'stopped'
        ? t('bots.dispatches.closed.statusStopped', 'Stopped')
        : t('bots.dispatches.closed.statusFailed', 'Failed')
  const dotClassName =
    outcome === 'completed'
      ? 'bg-status-success'
      : outcome === 'stopped'
        ? 'bg-subsession-status-kept'
        : 'bg-destructive'
  return (
    <span
      data-bot-subsession-lifecycle="closed"
      data-bot-subsession-closed-outcome={outcome}
      className="inline-flex h-6 min-w-0 shrink items-center gap-1 rounded-full border border-subsession-pill-border bg-subsession-pill-background px-2 text-2xs font-medium text-subsession-pill-foreground"
    >
      <span
        data-bot-subsession-status-dot={outcome}
        className={`size-1.5 shrink-0 rounded-full ${dotClassName}`}
        aria-hidden="true"
      />
      <span className="min-w-0 truncate">{label}</span>
    </span>
  )
}

export type BotSubsessionUnifiedHeaderViewProps = {
  compact?: boolean
  bot: Bot
  origin: BotReturnOrigin | null
  state: WorkerAutoCloseState | null
  closedOutcome?: SubsessionClosedOutcome | null
  nowMs: number
  environmentId?: string | null
  onKeepOpen: () => void
  onReturn: () => void
  onDetail?: () => void
  handover?: WorkerHandover | null
  onOpenHandover?: (() => void) | null
  actions: ReactNode
}

/** One in-flow 40px header: back navigation, lifecycle pill, and the pane's own tools. */
export function BotSubsessionUnifiedHeaderView({
  compact,
  bot,
  origin,
  state,
  closedOutcome = null,
  nowMs,
  environmentId = null,
  onKeepOpen,
  onReturn,
  onDetail,
  handover = null,
  onOpenHandover = null,
  actions
}: BotSubsessionUnifiedHeaderViewProps): React.JSX.Element {
  const t = useTranslate()
  const [moreOpen, setMoreOpen] = useState(false)
  const backLabel = t('bots.dispatches.backToBot', 'Back to {{name}}', { name: bot.name })
  const backAria = t('bots.dispatches.returnToBot', 'Back to {{name}} home chat', {
    name: bot.name
  })
  const moreLabel = t('bots.dispatches.moreActions', 'More actions')
  const detailLabel = t('bots.dispatches.detail', 'Item details')
  const hasActions = Boolean(actions) || Boolean(onDetail)
  return (
    <>
      <div
        data-bot-subsession-header=""
        className={`@container relative shrink-0 overflow-hidden text-xs text-foreground ${compact ? 'h-8 bg-tab-bar' : 'h-10 border-b border-subsession-header-border bg-subsession-header-background'}`}
      >
        <div className="flex h-full items-center gap-2 px-3 @max-[520px]:gap-1.5 @max-[520px]:px-2">
          <button
            type="button"
            data-bot-subsession-return-button=""
            aria-label={backAria}
            onClick={onReturn}
            title={backLabel}
            className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ChevronLeft className="size-3.5 shrink-0" aria-hidden="true" />
            {t('bots.apps.back', 'Back')}
          </button>
          <span aria-hidden="true" className="h-3.5 w-px shrink-0 bg-subsession-control-border" />
          <div className="flex min-w-0 flex-1 items-center gap-2 @max-[520px]:gap-1.5">
            {origin?.title ? (
              <span
                data-bot-subsession-hint=""
                title={origin.title}
                className="min-w-0 truncate text-xs text-muted-foreground"
              >
                {origin.title}
              </span>
            ) : null}
          </div>
          <div className="flex min-w-0 items-center gap-1.5 @max-[520px]:gap-1">
            {closedOutcome ? (
              <SubsessionClosedPill outcome={closedOutcome} />
            ) : (
              <SubsessionLifecyclePill
                state={state}
                nowMs={nowMs}
                environmentId={environmentId}
                onKeepOpen={onKeepOpen}
              />
            )}
            {state || closedOutcome ? (
              <span
                data-bot-subsession-separator=""
                aria-hidden="true"
                className="mx-0.5 h-3.5 w-px shrink-0 bg-subsession-control-border"
              />
            ) : null}
            <div
              data-bot-subsession-actions=""
              className="flex shrink-0 items-center gap-0.5 @max-[520px]:gap-0"
            >
              {hasActions ? (
                <Popover open={moreOpen} onOpenChange={setMoreOpen}>
                  <PopoverTrigger asChild>
                    <Button
                      type="button"
                      variant="chat-tool-inset"
                      size="icon-sm"
                      data-bot-subsession-more=""
                      aria-label={moreLabel}
                      title={moreLabel}
                    >
                      <Ellipsis className="size-4" aria-hidden="true" />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent
                    side="bottom"
                    align="end"
                    sideOffset={6}
                    className="w-auto max-w-[min(20rem,calc(100vw-2rem))] p-1.5"
                  >
                    <div data-bot-subsession-actions-menu="" className="flex flex-col gap-1">
                      {onDetail ? (
                        <button
                          type="button"
                          data-bot-subsession-detail=""
                          aria-label={detailLabel}
                          onClick={() => {
                            setMoreOpen(false)
                            onDetail()
                          }}
                          className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-xs text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <PanelRight
                            className="size-3.5 shrink-0 text-muted-foreground"
                            aria-hidden="true"
                          />
                          <span>{detailLabel}</span>
                        </button>
                      ) : null}
                      {actions ? (
                        <div className="flex flex-wrap items-center gap-0.5 px-1 py-0.5">
                          {actions}
                        </div>
                      ) : null}
                    </div>
                  </PopoverContent>
                </Popover>
              ) : null}
            </div>
          </div>
        </div>
      </div>
      {handover ? (
        <div
          data-bot-subsession-handover=""
          className="shrink-0 border-b border-subsession-header-border bg-subsession-header-background px-3 py-1.5"
        >
          <WorkerHandoverBanner handover={handover} onOpen={onOpenHandover} />
        </div>
      ) : null}
    </>
  )
}

type BotSubsessionPane = {
  bot: Bot
  worktreeId: string
  pane: Pick<NativeChatStructuredViewProps, 'tabId' | 'sessionId' | 'target' | 'isVisible'>
}

/** What a bot's worker chat says about itself, wherever its header is drawn. */
export function useBotSubsessionHeader({ bot, worktreeId, pane }: BotSubsessionPane) {
  const origin = useBotSubsessionReturnOrigin(worktreeId)
  const { state, nowMs, keepOpen, environmentId } = useNativeChatWorkerAutoClose({ pane })
  const tree = useBotChatTree(bot)
  const handover = useMemo(
    () => subsessionWorkerHandover(tree.chats, { sessionId: pane.sessionId }),
    [tree.chats, pane.sessionId]
  )
  const openHandover = useMemo(
    () => (handover ? workerHandoverOpener(bot, handover) : null),
    [bot, handover]
  )
  const handleReturn = (): void => {
    setBotSubsessionReturnOrigin(null)
    void openBotHomeTab(bot)
    openBotHomePanelFromSidebar(bot, () => {})
  }
  const itemUid = origin?.itemUid
  const handleDetail = itemUid
    ? (): void => {
        handleReturn()
        openBotDispatchItemDetail(bot, itemUid)
      }
    : undefined
  return {
    origin,
    state,
    nowMs,
    environmentId,
    onKeepOpen: keepOpen,
    onReturn: handleReturn,
    onDetail: handleDetail,
    handover,
    onOpenHandover: openHandover
  }
}

export function BotSubsessionUnifiedHeader({
  actions,
  ...subsession
}: BotSubsessionPane & { actions: ReactNode }): React.JSX.Element {
  const compact = useCompactTopBar()
  const header = useBotSubsessionHeader(subsession)
  return (
    <BotSubsessionUnifiedHeaderView
      compact={compact}
      bot={subsession.bot}
      actions={actions}
      {...header}
    />
  )
}
