import { BotInlineDispatchesBar } from './BotInlineDispatchesBar'
import { BotComposerNeedsYouBar } from './BotComposerNeedsYouBar'
import { BotServerOutageCard } from '../BotServerOutageCard'
import { useBotForWorkspace } from '../bot-workspace'
import { NativeChatWorkerAutoCloseBanner } from '../../native-chat/worker-lifetime/NativeChatWorkerAutoCloseBanner'
import type { NativeChatStructuredViewProps } from '../../native-chat/native-chat-view-types'
import type { NativeChatHostOutage } from '../../native-chat/host-access/use-native-chat-host-outage'
import React, { useMemo } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Folder,
  Loader2,
  MessageSquareText,
  X,
  Zap
} from 'lucide-react'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { openBotHomeTab } from '@/lib/bot-catalog'
import type { Bot } from '../../../../../shared/bot-types'
import { openBotHomePanelFromSidebar } from '../BotRow'
import { WorkerIdentityLabel } from '@/components/worker-identity/WorkerIdentityLabel'
import {
  dispatchIdentity,
  useDispatchRouteIdentities,
  type DispatchRouteIdentity
} from './use-dispatch-route-identities'
import {
  drillIntoBotDispatch,
  getBotDrawerKey,
  openBotDispatchItemDetail,
  setBotDispatchesDrawerOpen,
  setBotSubsessionReturnOrigin,
  toggleBotDispatchesDrawer,
  useBotDispatches,
  useBotDispatchesDrawerOpen,
  useOwningBotForSubsession,
  type BotDispatchEntry
} from './bot-dispatches-model'

/**
 * Layer 3 Trigger Button placed in the top-right of the Bot main stage header:
 * `⚡ 派发会话 (N)` showing active/total dispatched sub-sessions.
 */
export function BotDispatchesTriggerButton({ bot }: { bot: Bot }): React.JSX.Element {
  const t = useTranslate()
  const grouped = useBotDispatches(bot)
  const drawerKey = getBotDrawerKey(bot)
  const isOpen = useBotDispatchesDrawerOpen(drawerKey)
  const hasNeedsYou = grouped.needsYou.length > 0
  const countText =
    grouped.activeCount > 0 && grouped.activeCount !== grouped.totalCount
      ? `${grouped.activeCount}/${grouped.totalCount}`
      : `${grouped.totalCount}`

  return (
    <button
      type="button"
      data-bot-dispatches-trigger=""
      aria-expanded={isOpen}
      aria-label={t('bots.dispatches.triggerAria', '派发会话 ({{count}})', {
        count: grouped.totalCount
      })}
      onClick={(event) => {
        event.stopPropagation()
        toggleBotDispatchesDrawer(drawerKey)
      }}
      className={cn(
        'mr-1 inline-flex h-7 shrink-0 items-center gap-1 rounded-md px-2 text-xs font-medium transition-colors',
        isOpen
          ? 'bg-accent text-foreground'
          : hasNeedsYou
            ? 'bg-amber-500/15 text-amber-700 hover:bg-amber-500/25 dark:text-amber-300'
            : 'text-muted-foreground hover:bg-accent/70 hover:text-foreground'
      )}
    >
      <Zap className="size-3.5 shrink-0" aria-hidden="true" />
      <span data-bot-dispatches-label="">{t('bots.dispatches.triggerLabel', '派发会话')}</span>
      <span className="tabular-nums opacity-80">({countText})</span>
    </button>
  )
}

function DrawerGroupSection({
  title,
  icon,
  entries,
  bot,
  routes,
  showProject
}: {
  title: string
  icon: React.ReactNode
  entries: readonly BotDispatchEntry[]
  bot: Bot
  routes: ReadonlyMap<string, DispatchRouteIdentity>
  showProject: boolean
}): React.JSX.Element | null {
  if (entries.length === 0) {
    return null
  }
  return (
    <section className="flex flex-col gap-1.5" data-bot-dispatches-group={title}>
      <div className="flex items-center gap-1.5 px-1 text-[11px] font-semibold tracking-wide text-muted-foreground">
        {icon}
        <span>{title}</span>
        <span className="tabular-nums opacity-75">({entries.length})</span>
      </div>
      <div className="flex flex-col gap-1">
        {entries.map((entry) => (
          <div
            key={entry.id}
            data-bot-dispatch-drawer-item={entry.worktreeId}
            className="group flex w-full flex-col gap-1.5 rounded-lg border border-border/60 bg-background/70 px-2.5 py-2 text-left transition-colors hover:border-border hover:bg-accent/40"
          >
            <button
              type="button"
              data-bot-dispatch-open-item={entry.worktreeId}
              onClick={() => openBotDispatchItemDetail(bot, entry.itemUid)}
              className="flex w-full flex-col gap-1 text-left"
            >
              <div className="flex items-center gap-1.5">
                <span
                  className="min-w-0 flex-1 truncate text-xs font-medium text-foreground"
                  title={entry.title}
                >
                  {entry.title}
                </span>
                <WorkerIdentityLabel
                  {...dispatchIdentity(entry, routes)}
                  className="max-w-[55%] shrink-0"
                />
              </div>
              <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                {showProject && entry.projectName ? (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded bg-muted/70 px-1.5 py-0.5 text-[10.5px]">
                    <Folder className="size-2.5 shrink-0" aria-hidden="true" />
                    <span className="max-w-[110px] truncate">{entry.projectName}</span>
                  </span>
                ) : null}
                {entry.summary ? (
                  <span className="min-w-0 flex-1 truncate">{entry.summary}</span>
                ) : null}
              </div>
            </button>
            <div className="flex items-center justify-between gap-2 border-t border-border/40 pt-1 text-[11px]">
              <button
                type="button"
                data-bot-dispatch-activity-link={entry.worktreeId}
                onClick={() => openBotDispatchItemDetail(bot, entry.itemUid)}
                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              >
                <MessageSquareText className="size-3 shrink-0" aria-hidden="true" />
                <span>活动与评论</span>
              </button>
              <button
                type="button"
                data-bot-dispatch-live-session={entry.worktreeId}
                onClick={() => drillIntoBotDispatch(bot, entry.worktreeId)}
                className="inline-flex items-center gap-0.5 rounded-full bg-primary/10 px-2 py-0.5 font-medium text-primary transition-colors hover:bg-primary/20"
              >
                <span>实时会话</span>
                <ChevronRight className="size-3" aria-hidden="true" />
              </button>
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}

/**
 * Layer 3 Slide-Over Drawer displaying all dispatched sub-sessions for the active Bot,
 * grouped into Running / Needs you / Completed.
 */
export function BotDispatchesDrawer({ bot }: { bot: Bot }): React.JSX.Element | null {
  const t = useTranslate()
  const drawerKey = getBotDrawerKey(bot)
  const isOpen = useBotDispatchesDrawerOpen(drawerKey)
  const grouped = useBotDispatches(bot)
  const ordered = useMemo<BotDispatchEntry[]>(
    () => [...grouped.needsYou, ...grouped.running, ...grouped.completed],
    [grouped]
  )
  const routes = useDispatchRouteIdentities(ordered)
  const showProject = useMemo(
    () => new Set(ordered.map((entry) => entry.projectName).filter(Boolean)).size > 1,
    [ordered]
  )

  if (!isOpen) {
    return null
  }

  return (
    <aside
      data-bot-dispatches-drawer=""
      aria-label={t('bots.dispatches.drawerTitle', '派发会话')}
      className="absolute inset-y-0 right-0 z-30 flex w-80 max-w-[85%] flex-col border-l border-border bg-popover/98 text-popover-foreground shadow-floating backdrop-blur-sm"
    >
      <div className="flex items-center justify-between border-b border-border/70 px-3 py-2.5">
        <div className="flex items-center gap-1.5 text-xs font-semibold">
          <Zap className="size-3.5 text-primary" aria-hidden="true" />
          <span>{t('bots.dispatches.drawerTitle', '派发会话')}</span>
          <span className="tabular-nums text-muted-foreground">({grouped.totalCount})</span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            data-bot-dispatches-open-panel=""
            onClick={() => openBotDispatchItemDetail(bot, null)}
            className="rounded px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          >
            {t('bots.dispatches.openActivityPanel', '事项面板')}
          </button>
          <button
            type="button"
            data-bot-dispatches-drawer-close=""
            onClick={() => setBotDispatchesDrawerOpen(null)}
            aria-label={t('common.close', '关闭')}
            className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          >
            <X className="size-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-3 scrollbar-sleek">
        {grouped.totalCount === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-1 py-10 text-center text-xs text-muted-foreground">
            <Zap className="size-5 opacity-40" aria-hidden="true" />
            <span>{t('bots.dispatches.empty', '暂无派发的子会话')}</span>
          </div>
        ) : (
          <>
            <DrawerGroupSection
              title={t('bots.dispatches.groupNeedsYou', '需确认')}
              icon={<AlertTriangle className="size-3 text-amber-500" aria-hidden="true" />}
              entries={grouped.needsYou}
              bot={bot}
              routes={routes}
              showProject={showProject}
            />
            <DrawerGroupSection
              title={t('bots.dispatches.groupRunning', '运行中')}
              icon={
                <Loader2
                  className="size-3 text-sky-500 motion-safe:animate-spin"
                  aria-hidden="true"
                />
              }
              entries={grouped.running}
              bot={bot}
              routes={routes}
              showProject={showProject}
            />
            <DrawerGroupSection
              title={t('bots.dispatches.groupCompleted', '已完成')}
              icon={<CheckCircle2 className="size-3 text-emerald-500" aria-hidden="true" />}
              entries={grouped.completed}
              bot={bot}
              routes={routes}
              showProject={showProject}
            />
          </>
        )}
      </div>
    </aside>
  )
}

/**
 * Layer 3 Sub-session Return Navigation Bar:
 * Ultra-light top bar shown when viewing a Bot-dispatched sub-session so the user can
 * return to the owning Bot's main chat in one click (or stay and steer the sub-session directly).
 */
export function BotSubsessionReturnBar({
  worktreeId
}: {
  worktreeId: string | null
}): React.JSX.Element | null {
  const t = useTranslate()
  const owningBot = useOwningBotForSubsession(worktreeId)

  if (!owningBot || !worktreeId) {
    return null
  }

  const handleReturn = (): void => {
    setBotSubsessionReturnOrigin(null)
    void openBotHomeTab(owningBot)
    openBotHomePanelFromSidebar(owningBot, () => {})
  }

  return (
    <div
      data-bot-subsession-return-bar=""
      className="flex shrink-0 items-center justify-between gap-2 border-b border-border/60 bg-muted/30 px-3 py-1.5 text-xs"
    >
      <button
        type="button"
        data-bot-subsession-return-button=""
        onClick={handleReturn}
        className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-medium text-foreground transition-colors hover:bg-accent"
      >
        <ChevronLeft className="size-3.5 shrink-0" aria-hidden="true" />
        <span>
          {t('bots.dispatches.returnToBot', '返回 {{name}} 主聊天', { name: owningBot.name })}
        </span>
      </button>
      <span className="truncate text-[11px] text-muted-foreground">
        {t('bots.dispatches.steerHint', '可直接在此子会话插话纠偏')}
      </span>
    </div>
  )
}

export function BotStageTopBanner({
  pageBot,
  worktreeId
}: {
  pageBot: Bot | null
  worktreeId: string | null
}): React.JSX.Element | null {
  return pageBot ? (
    <BotInlineDispatchesBar bot={pageBot} />
  ) : (
    <BotSubsessionReturnBar worktreeId={worktreeId} />
  )
}

export function BotStageDockSlot({
  pageBot,
  composerShown,
  botServerDown,
  hostOutage
}: {
  pageBot: Bot | null
  composerShown: boolean
  botServerDown: boolean
  hostOutage: NativeChatHostOutage | null
}): React.JSX.Element | null {
  return (
    <>
      {botServerDown && hostOutage ? (
        <BotServerOutageCard key={hostOutage.environmentId} outage={hostOutage} />
      ) : null}
      {composerShown && pageBot ? <BotComposerNeedsYouBar bot={pageBot} /> : null}
    </>
  )
}

export function BotStageDrawerSlot({ pageBot }: { pageBot: Bot | null }): React.JSX.Element | null {
  return pageBot ? <BotDispatchesDrawer bot={pageBot} /> : null
}

export function useBotStageChrome(args: {
  pane: Omit<NativeChatStructuredViewProps, 'mode'>
  ownerWorktreeId: string | null | undefined
  hostOutage: NativeChatHostOutage | null
}) {
  const pageBot = useBotForWorkspace(args.ownerWorktreeId ?? null)
  const botServerDown =
    pageBot !== null && args.hostOutage !== null && args.hostOutage.kind !== 'stopped'
  return {
    botServerDown,
    topBanner: (
      <>
        <NativeChatWorkerAutoCloseBanner pane={args.pane} />
        <BotStageTopBanner pageBot={pageBot} worktreeId={args.ownerWorktreeId ?? null} />
      </>
    ),
    dockSlot: (composerShown: boolean) => (
      <BotStageDockSlot
        pageBot={pageBot}
        composerShown={composerShown}
        botServerDown={botServerDown}
        hostOutage={args.hostOutage}
      />
    ),
    drawerSlot: <BotStageDrawerSlot pageBot={pageBot} />
  }
}

export { BotComposerNeedsYouBar }
