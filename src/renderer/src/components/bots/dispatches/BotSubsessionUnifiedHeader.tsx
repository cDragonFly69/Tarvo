import type { ReactNode } from 'react'
import { ArrowLeft, Check, PanelRight, Timer } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { openBotHomeTab } from '@/lib/bot-catalog'
import { workerKeepOpenLabel } from '@/runtime/agent-orchestration/worker-auto-close'
import type { Bot } from '../../../../../shared/bot-types'
import type { WorkerAutoCloseState } from '../../../../../shared/orchestration/workers/worker-auto-close'
import { BannerLiveRegion } from '../../terminal-pane/appearance/pane-top-banner/PaneTopWarningBanner'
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
        className="inline-flex h-6 min-w-0 shrink items-center gap-1 rounded-full border border-chat-thinking-deepseek/20 bg-chat-thinking-deepseek/10 px-2 text-[11px] font-medium text-chat-thinking-deepseek"
      >
        <Check className="size-3 shrink-0" aria-hidden="true" />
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
        className="inline-flex h-6 min-w-0 shrink items-center gap-1 rounded-full border border-status-success-border bg-status-success-background px-2 text-[11px] font-medium text-status-success @max-[520px]:gap-0.5"
      >
        <BannerLiveRegion announcement={copy.announcement} />
        <span
          className="size-1.5 shrink-0 rounded-full bg-status-success motion-safe:animate-pulse"
          aria-hidden="true"
        />
        <span className="min-w-0 truncate">{copy.title}</span>
        <button
          type="button"
          data-worker-keep-open=""
          onClick={onKeepOpen}
          className="h-5 shrink-0 rounded-full px-1.5 text-[11px] font-semibold text-inherit transition-colors hover:bg-status-success-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-status-success/40"
        >
          {keepOpenLabel}
        </button>
      </span>
    )
  }
  return (
    <span
      data-bot-subsession-lifecycle="closing"
      className="inline-flex h-6 min-w-0 shrink items-center gap-1 rounded-full border border-status-warning-border bg-status-warning-background px-2 text-[11px] font-medium text-status-warning-text @max-[520px]:gap-0.5"
    >
      <BannerLiveRegion announcement={copy.announcement} />
      <Timer className="size-3 shrink-0" aria-hidden="true" />
      <span className="min-w-0 truncate">{copy.title}</span>
      <button
        type="button"
        data-worker-keep-open=""
        onClick={onKeepOpen}
        className="h-5 shrink-0 rounded-full px-1.5 text-[11px] font-semibold text-inherit transition-colors hover:bg-status-warning-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-status-warning/40"
      >
        {keepOpenLabel}
      </button>
    </span>
  )
}

export type BotSubsessionUnifiedHeaderViewProps = {
  bot: Bot
  origin: BotReturnOrigin | null
  state: WorkerAutoCloseState | null
  nowMs: number
  environmentId?: string | null
  onKeepOpen: () => void
  onReturn: () => void
  onDetail?: () => void
  actions: ReactNode
}

/** One in-flow 40px header: back navigation, lifecycle pill, and the pane's own tools. */
export function BotSubsessionUnifiedHeaderView({
  bot,
  origin,
  state,
  nowMs,
  environmentId = null,
  onKeepOpen,
  onReturn,
  onDetail,
  actions
}: BotSubsessionUnifiedHeaderViewProps): React.JSX.Element {
  const t = useTranslate()
  const backLabel = t('bots.dispatches.backToBot', 'Back to {{name}}', { name: bot.name })
  const backAria = t('bots.dispatches.returnToBot', 'Back to {{name}} home chat', {
    name: bot.name
  })
  const subsessionLabel = t('bots.dispatches.subsessionLabel', 'Subsession')
  const steerHint = t('bots.dispatches.steerHint', 'Send a message to steer this session')
  return (
    <div
      data-bot-subsession-header=""
      className="@container relative h-10 shrink-0 overflow-hidden border-b border-border/70 bg-muted/40 bg-linear-to-r from-callout-note/[0.05] via-callout-note/[0.02] to-transparent text-xs text-foreground dark:border-white/10 dark:bg-white/[0.04] dark:from-callout-note/[0.08] dark:via-callout-note/[0.03] dark:to-transparent"
    >
      <div className="flex h-full items-center gap-2 px-3 @max-[520px]:gap-1.5 @max-[520px]:px-2">
        <div className="flex min-w-0 flex-1 items-center gap-2 @max-[520px]:gap-1.5">
          <button
            type="button"
            data-bot-subsession-return-button=""
            aria-label={backAria}
            onClick={onReturn}
            className="inline-flex h-7 min-w-0 shrink items-center gap-1 rounded-full border border-callout-note/20 bg-callout-note/10 px-2.5 text-xs font-medium text-callout-note transition-colors hover:bg-callout-note/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-callout-note/40 @max-[520px]:px-2"
          >
            <ArrowLeft className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">{backLabel}</span>
          </button>
          <span
            data-bot-subsession-hint=""
            className="hidden min-w-0 truncate text-[11.5px] text-muted-foreground @min-[620px]:inline"
          >
            {subsessionLabel} · {origin?.title ?? steerHint}
          </span>
          {onDetail ? (
            <button
              type="button"
              data-bot-subsession-detail=""
              aria-label={t('bots.dispatches.detail', 'Item details')}
              onClick={onDetail}
              className="hidden size-6 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-callout-note/10 hover:text-callout-note focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-callout-note/40 @min-[620px]:inline-flex"
            >
              <PanelRight className="size-3.5" aria-hidden="true" />
            </button>
          ) : null}
        </div>
        <div className="flex min-w-0 items-center gap-1.5 @max-[520px]:gap-1">
          <SubsessionLifecyclePill
            state={state}
            nowMs={nowMs}
            environmentId={environmentId}
            onKeepOpen={onKeepOpen}
          />
          <span
            data-bot-subsession-separator=""
            aria-hidden="true"
            className="mx-0.5 h-3.5 w-px shrink-0 bg-border dark:bg-white/15"
          />
          <div
            data-bot-subsession-actions=""
            className="flex shrink-0 items-center gap-0.5 @max-[520px]:gap-0"
          >
            {actions}
          </div>
        </div>
      </div>
    </div>
  )
}

export function BotSubsessionUnifiedHeader({
  bot,
  worktreeId,
  pane,
  actions
}: {
  bot: Bot
  worktreeId: string
  pane: Pick<NativeChatStructuredViewProps, 'tabId' | 'sessionId' | 'target' | 'isVisible'>
  actions: ReactNode
}): React.JSX.Element {
  const origin = useBotSubsessionReturnOrigin(worktreeId)
  const { state, nowMs, keepOpen, environmentId } = useNativeChatWorkerAutoClose({ pane })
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
  return (
    <BotSubsessionUnifiedHeaderView
      bot={bot}
      origin={origin}
      state={state}
      nowMs={nowMs}
      environmentId={environmentId}
      onKeepOpen={keepOpen}
      onReturn={handleReturn}
      onDetail={handleDetail}
      actions={actions}
    />
  )
}
