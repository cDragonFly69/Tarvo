import { DispatchStatus } from './BotInlineDispatchesBar'
import {
  drillIntoBotDispatch,
  getBotDrawerKey,
  setBotDispatchesDrawerOpen,
  useBotDispatchesDrawerOpen
} from './bot-dispatch-navigation'
import {
  filterDispatches,
  useBotDispatches,
  usePageDispatches,
  type BotDispatchEntry
} from './bot-dispatches-model'
import { useEffect, useRef, useState } from 'react'
import {
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  Folder,
  MessageSquareText,
  Search,
  X
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/class-names'
import { Input } from '@/components/ui/input'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useAppStore } from '@/store'
import { useTranslate } from '@/i18n/use-translate'
import { formatAgentTypeLabel } from '../../../../../shared/agent-status/presentation/agent-type-label'
import type { Bot } from '../../../../../shared/bot-types'
import { NativeChatMessageTimestamp } from '../../native-chat/messages/rows/NativeChatMessageTimestamp'
import { setBotSettingsPlace } from '../settings-view/bot-settings-place'
import { WorkerIdentityLabel } from '@/components/worker-identity/WorkerIdentityLabel'
import { dispatchIdentity, useDispatchRouteIdentities } from './use-dispatch-route-identities'
import { WorkerHandoverBanner } from '../WorkerHandoverBanner'
import { workerHandoverOpener } from '../worker-handover-open'

export function BotDispatchesTriggerButton({ bot }: { bot: Bot }): React.JSX.Element | null {
  const t = useTranslate()
  const grouped = usePageDispatches()
  const key = getBotDrawerKey(bot)
  const visible = useAppStore((s) => s.rightSidebarOpen && s.rightSidebarTab === 'bot-activity')
  const open = useBotDispatchesDrawerOpen(key) && visible
  const needsYouCount = grouped.needsYou.length
  const runningCount = grouped.running.length
  const activeCount = grouped.active.length
  const label =
    needsYouCount > 0
      ? t('bots.dispatches.unifiedNeedsYou', '{{count}} awaiting approval', {
          count: needsYouCount
        })
      : runningCount > 0
        ? t('bots.dispatches.unifiedRunning', '{{count}} tasks running', {
            count: runningCount
          })
        : activeCount > 0
          ? t('bots.dispatches.unifiedRunning', '{{count}} tasks running', {
              count: activeCount
            })
          : t('bots.dispatches.unifiedIdle', 'Background tasks ({{count}})', {
              count: grouped.totalCount
            })
  if (grouped.totalCount === 0) {
    return null
  }
  const dotClass =
    needsYouCount > 0
      ? 'bg-agent-question motion-safe:animate-pulse'
      : runningCount > 0 || activeCount > 0
        ? 'bg-agent-working motion-safe:animate-pulse'
        : 'bg-muted-foreground/55'
  return (
    <Button
      variant="outline"
      size="sm"
      data-bot-dispatches-trigger=""
      data-unified-task-pill=""
      aria-expanded={open}
      aria-label={label}
      onClick={(event) => {
        event.stopPropagation()
        if (open) {
          return setBotDispatchesDrawerOpen(null)
        }
        setBotSettingsPlace('panel', null)
        const state = useAppStore.getState()
        state.setRightSidebarTab('bot-activity')
        state.setRightSidebarOpen(true)
        setBotDispatchesDrawerOpen(key)
      }}
      className="mr-1 h-7 gap-1.5 rounded-full border-border/80 bg-background/80 px-2.5 text-xs font-medium shadow-none hover:bg-accent"
    >
      <span aria-hidden className={cn('size-1.5 shrink-0 rounded-full', dotClass)} />
      <span className="tabular-nums">{label}</span>
      <ChevronDown
        aria-hidden
        className={cn(
          'size-3 shrink-0 text-muted-foreground transition-transform duration-150',
          open && 'rotate-180'
        )}
      />
    </Button>
  )
}

const HISTORY_PAGE = 5

function DrawerGroupSection({
  title,
  entries,
  bot,
  history = false,
  onItem
}: {
  title: string
  entries: readonly BotDispatchEntry[]
  bot: Bot
  history?: boolean
  onItem: (uid: string) => void
}): React.JSX.Element | null {
  const t = useTranslate()
  const [showAll, setShowAll] = useState(false)
  const routes = useDispatchRouteIdentities(entries)
  if (!entries.length) {
    return null
  }
  const shown = history && !showAll ? entries.slice(0, HISTORY_PAGE) : entries
  return (
    <details
      open
      className="group/section border-b border-border py-2 last:border-0"
      data-bot-dispatches-group={title}
    >
      <summary className="flex min-h-9 cursor-pointer list-none items-center gap-2 rounded-md text-[13px] font-semibold hover:bg-accent">
        <ChevronRight className="size-4 text-muted-foreground group-open/section:rotate-90" />
        {title}
        <span className="rounded-md bg-muted px-1.5 text-xs font-normal tabular-nums text-muted-foreground">
          {entries.length}
        </span>
      </summary>
      {shown.map((entry) => {
        const open = (): void => drillIntoBotDispatch(bot, entry)
        const uid = entry.itemUid
        const detail = uid ? () => onItem(uid) : open
        return (
          <div
            key={entry.id}
            className="flex min-w-0 items-start gap-2.5 py-2.5"
            data-bot-dispatch-drawer-item={entry.id}
          >
            <span className="pt-0.5">
              <DispatchStatus entry={entry} />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex min-w-0 items-center gap-1.5">
                <button
                  type="button"
                  data-bot-dispatch-open-item={entry.id}
                  onClick={detail}
                  className={
                    history
                      ? 'block min-w-0 flex-1 truncate text-left text-[13px] hover:underline'
                      : 'min-w-0 text-left text-sm font-medium [overflow-wrap:anywhere] hover:underline'
                  }
                >
                  {entry.title}
                </button>
                <WorkerIdentityLabel
                  {...dispatchIdentity(entry, routes)}
                  className="max-w-[45%] min-w-0 shrink-0"
                />
              </div>
              {!history && (
                <div className="mt-1 flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                  {entry.projectName && <Folder className="size-3.5 shrink-0" />}
                  <span className="truncate">
                    {[entry.projectName, entry.agentType && formatAgentTypeLabel(entry.agentType)]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                  {entry.updatedAt > 0 && (
                    <NativeChatMessageTimestamp
                      timestamp={entry.updatedAt}
                      className="ml-auto shrink-0"
                    />
                  )}
                </div>
              )}
              {!history && entry.summary && (
                <p className="mt-1 line-clamp-2 text-[13px] text-muted-foreground [overflow-wrap:anywhere]">
                  {entry.summary}
                </p>
              )}
              {entry.handover ? (
                <WorkerHandoverBanner
                  handover={entry.handover}
                  onOpen={workerHandoverOpener(bot, entry.handover)}
                  className="mt-1.5"
                />
              ) : null}
              {!history && (
                <div className="mt-1 flex flex-wrap gap-2">
                  {uid && (
                    <Button variant="ghost-muted" size="xs" onClick={detail}>
                      <MessageSquareText />
                      {t('bots.dispatches.activity', 'Activity and comments')}
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="xs"
                    data-bot-dispatch-live-session={entry.id}
                    onClick={open}
                  >
                    {t('bots.dispatches.live', 'Live session')}
                    <ArrowUpRight />
                  </Button>
                </div>
              )}
            </div>
            {history && entry.updatedAt > 0 && (
              <NativeChatMessageTimestamp
                timestamp={entry.updatedAt}
                className="shrink-0 text-xs text-muted-foreground"
              />
            )}
            {history && uid && (
              <Button
                variant="ghost-inset"
                size="icon-xs"
                aria-label={t('bots.dispatches.viewSubsession', 'View session')}
                className="-my-1.5"
                onClick={open}
              >
                <ArrowUpRight />
              </Button>
            )}
          </div>
        )
      })}
      {history && entries.length > HISTORY_PAGE && (
        <Button variant="ghost-muted" size="sm" onClick={() => setShowAll(!showAll)}>
          {showAll
            ? t('bots.items.view.showLess', 'Show less')
            : t('bots.dispatches.more', 'Show {{count}} more', {
                count: entries.length - HISTORY_PAGE
              })}
        </Button>
      )}
    </details>
  )
}

export function BotDispatchesDrawer({
  bot,
  onItem,
  onOverview
}: {
  bot: Bot
  onItem: (uid: string) => void
  onOverview: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const [query, setQuery] = useState('')
  const grouped = useBotDispatches(bot)
  const results = filterDispatches(grouped, query)
  const drawer = useRef<HTMLElement>(null)
  const close = (): void => setBotDispatchesDrawerOpen(null)
  useEffect(() => {
    const dismiss = (event: PointerEvent): void => {
      if (
        event.target instanceof Element &&
        !drawer.current?.contains(event.target) &&
        !event.target.closest('[data-bot-dispatches-trigger], [role="dialog"], [role="menu"]')
      ) {
        setBotDispatchesDrawerOpen(null)
      }
    }
    document.addEventListener('pointerdown', dismiss)
    return () => document.removeEventListener('pointerdown', dismiss)
  }, [])
  return (
    <aside
      ref={drawer}
      data-bot-dispatches-drawer=""
      aria-label={t('bots.dispatches.drawerTitle', 'Dispatched sessions')}
      className="flex min-h-0 min-w-0 flex-1 flex-col gap-2 px-5 text-foreground"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
          event.stopPropagation()
          close()
        }
      }}
    >
      <div className="flex min-h-13 items-center gap-2">
        <h2 className="text-base font-semibold">
          {t('bots.dispatches.drawerTitle', 'Dispatched sessions')}
        </h2>
        <span className="rounded-md bg-muted px-1.5 text-xs tabular-nums text-muted-foreground">
          {grouped.totalCount}
        </span>
        <Button size="xs" variant="ghost-muted" className="ml-auto" onClick={onOverview}>
          {t('bots.dispatches.overview', 'Task overview')}
        </Button>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={t('bots.dispatches.close', 'Close')}
              onClick={close}
            >
              <X />
            </Button>
          </TooltipTrigger>
          <TooltipContent>{t('bots.dispatches.close', 'Close')}</TooltipContent>
        </Tooltip>
      </div>
      <label className="relative flex items-center">
        <Search className="pointer-events-none absolute left-3 size-4 text-muted-foreground" />
        <Input
          autoFocus
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          inset="leadingIcon"
          aria-label={t('bots.dispatches.search', 'Search dispatched sessions')}
          placeholder={t('bots.dispatches.searchHint', 'Search sessions, projects, or workers')}
        />
      </label>
      <div key={query} className="scrollbar-sleek min-h-0 flex-1 overflow-y-auto">
        <DrawerGroupSection
          title={t('bots.dispatches.groupNeedsYou', 'Needs you')}
          entries={results.needsYou}
          bot={bot}
          onItem={onItem}
        />
        <DrawerGroupSection
          title={t('bots.dispatches.groupRunning', 'Running')}
          entries={results.running}
          bot={bot}
          onItem={onItem}
        />
        <DrawerGroupSection
          title={t('bots.dispatches.history', 'Session history')}
          entries={results.completed}
          bot={bot}
          history
          onItem={onItem}
        />
        {!results.totalCount && (
          <p className="py-5 text-center text-sm text-muted-foreground">
            {grouped.totalCount
              ? t('bots.dispatches.noMatch', 'No matching sessions')
              : t('bots.dispatches.empty', 'No dispatched sessions yet')}
          </p>
        )}
      </div>
    </aside>
  )
}
