// The chat pill shows avatar + name + bot switcher + compact worker status dot cluster.
// Header containers at most 260 CSS px wide hide it entirely.
import { useMemo, useState, useSyncExternalStore } from 'react'
import { ChevronDown, LayoutPanelLeft, Plus } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { openBotHomeTab, useBots } from '@/lib/bot-catalog'
import {
  readBotHostState,
  readBotItemsNeedingOwner,
  subscribeToBotChanges
} from '@/lib/bot-catalog-snapshot'
import { selectFolderWorkspaceOnHost } from '@/store/folder-workspaces/folder-workspace-record-index'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import type { Bot } from '../../../../../shared/bot-types'
import type { BotOnHost } from '@/lib/bot-hosts'
import type { FolderWorkspace } from '../../../../../shared/folder-workspaces/folder-workspace-types'
import { BotAvatar } from '../BotAvatar'
import { openBotHomePanelFromSidebar } from '../BotRow'
import { LazyNewBotDialog } from '../lazy-bot-dialogs'
import { useBotWorkerWorkspaceStatuses, useBotWorkerWorkspaces } from '../use-bot-worker-statuses'
import './bot-home-banner.css'

/** The chat is on its bot’s page, so this opens that bot’s Activity panel. */
function openBotActivityPanel(): void {
  const { setRightSidebarTab, setRightSidebarOpen } = useAppStore.getState()
  setRightSidebarTab('bot-activity')
  setRightSidebarOpen(true)
}

function BotWorkerDotCluster({
  bot,
  home
}: {
  bot: Bot
  home: FolderWorkspace
}): React.JSX.Element | null {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const { childWorktrees } = useBotWorkerWorkspaces(home)
  const workspaceIds = useMemo(
    () => childWorktrees.map((worktree) => worktree.id),
    [childWorktrees]
  )
  const statusById = useBotWorkerWorkspaceStatuses(workspaceIds)
  const readNeeds = (): number =>
    !bot.paused && readBotHostState(bot.hostId) === 'live'
      ? (readBotItemsNeedingOwner(bot) ?? 0)
      : 0
  const needsYou = useSyncExternalStore(subscribeToBotChanges, readNeeds, readNeeds)

  const { workingCount, attentionCount, idleCount } = useMemo(() => {
    let working = 0
    let attention = 0
    let idle = 0
    for (const worktree of childWorktrees) {
      const status = statusById.get(worktree.id)
      if (status === 'working' || status === 'monitoring' || status === 'active') {
        working += 1
      } else if (status === 'permission' || status === 'unconfirmed' || status === 'failed') {
        attention += 1
      } else {
        idle += 1
      }
    }
    return { workingCount: working, attentionCount: attention, idleCount: idle }
  }, [childWorktrees, statusById])

  const totalNeeds = needsYou + attentionCount
  const totalWorkers = childWorktrees.length
  if (totalWorkers === 0 && totalNeeds === 0) {
    return null
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          data-bot-home-banner-dots=""
          aria-label={t('bots.homeBanner.workersSummary', 'Workers status')}
          onClick={(event) => event.stopPropagation()}
        >
          {totalNeeds > 0 ? (
            <span className="inline-flex items-center gap-1">
              <span aria-hidden className="size-1.5 rounded-full bg-agent-question" />
              <span className="tabular-nums">{totalNeeds}</span>
            </span>
          ) : null}
          {workingCount > 0 ? (
            <span className="inline-flex items-center gap-1">
              <span aria-hidden className="size-1.5 rounded-full bg-agent-working" />
              <span className="tabular-nums">{workingCount}</span>
            </span>
          ) : null}
          {totalNeeds === 0 && workingCount === 0 && idleCount > 0 ? (
            <span className="inline-flex items-center gap-1 text-muted-foreground">
              <span aria-hidden className="size-1.5 rounded-full bg-emerald-500/80" />
              <span className="tabular-nums">{idleCount}</span>
            </span>
          ) : null}
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="center"
        sideOffset={8}
        className="w-72 rounded-xl border border-border bg-popover p-2 text-popover-foreground shadow-floating"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between px-2 py-1 text-xs font-medium text-muted-foreground">
          <span>
            {t('bots.homeBanner.workersHeading', 'Workers ({{count}})', { count: totalWorkers })}
          </span>
          {totalNeeds > 0 ? (
            <button
              type="button"
              className="text-agent-question hover:underline"
              onClick={() => {
                setOpen(false)
                openBotActivityPanel()
              }}
            >
              {t('bots.homeBanner.needsYouCount', '{{count}} need you', { count: totalNeeds })}
            </button>
          ) : null}
        </div>
        {childWorktrees.length === 0 ? (
          <p className="px-2 py-2 text-xs text-muted-foreground">
            {t('bots.homeBanner.noWorkers', 'No active worker workspaces')}
          </p>
        ) : (
          <div className="mt-1 flex max-h-64 flex-col gap-0.5 overflow-y-auto">
            {childWorktrees.map((worktree) => {
              const status = statusById.get(worktree.id)
              const dotClass =
                status === 'permission' || status === 'unconfirmed' || status === 'failed'
                  ? 'bg-agent-question'
                  : status === 'working' || status === 'monitoring' || status === 'active'
                    ? 'bg-agent-working'
                    : 'bg-emerald-500/80'
              const label = worktree.displayName || worktree.branch || worktree.id
              return (
                <button
                  key={worktree.id}
                  type="button"
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors hover:bg-accent"
                  onClick={() => {
                    setOpen(false)
                    useAppStore.getState().setActiveWorktree(worktree.id)
                  }}
                >
                  <span aria-hidden className={`size-1.5 shrink-0 rounded-full ${dotClass}`} />
                  <span className="min-w-0 flex-1 truncate font-medium text-foreground">
                    {label}
                  </span>
                </button>
              )
            })}
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}

export function BotHomeBanner({
  bot
}: {
  bot: Pick<Bot, 'id' | 'name' | 'avatar'> & BotOnHost
}): React.JSX.Element {
  const t = useTranslate()
  const bots = useBots()
  const [newBotOpen, setNewBotOpen] = useState(false)

  const fullBot = useMemo(
    () => bots.find((entry) => entry.id === bot.id && entry.hostId === bot.hostId) ?? null,
    [bots, bot.id, bot.hostId]
  )
  const home = useAppStore((state) =>
    fullBot
      ? (selectFolderWorkspaceOnHost(state, fullBot.folderWorkspaceId, fullBot.hostId) ?? null)
      : null
  )

  return (
    <>
      <div data-bot-home-banner="">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              data-bot-home-banner-trigger=""
              aria-label={t('bots.tabs.homeBanner', "Open {{name}}'s page", { name: bot.name })}
              onClick={(event) => event.stopPropagation()}
            >
              <BotAvatar bot={bot} className="rounded-full text-3xs" />
              <span data-bot-home-banner-name="">{bot.name}</span>
              <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="center"
            sideOffset={8}
            className="w-60"
            onClick={(event) => event.stopPropagation()}
          >
            {bots.map((entry) => {
              const current = entry.id === bot.id && entry.hostId === bot.hostId
              return (
                <DropdownMenuItem
                  key={`${entry.hostId}:${entry.id}`}
                  onSelect={() => {
                    if (current) {
                      openBotActivityPanel()
                      return
                    }
                    void openBotHomeTab(entry)
                    openBotHomePanelFromSidebar(entry, () => {})
                  }}
                >
                  <BotAvatar bot={entry} className="size-5 shrink-0 rounded-full text-3xs" />
                  <span className="min-w-0 flex-1 truncate font-medium">{entry.name}</span>
                  {current ? (
                    <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-foreground/70" />
                  ) : null}
                </DropdownMenuItem>
              )
            })}
            {bots.length > 0 ? <DropdownMenuSeparator /> : null}
            <DropdownMenuItem onSelect={openBotActivityPanel}>
              <LayoutPanelLeft className="size-3.5" />
              {t('bots.homeBanner.openPanel', 'Open bot overview')}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setNewBotOpen(true)}>
              <Plus className="size-3.5" />
              {t('bots.section.newBot', 'New bot')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        {fullBot && home ? <BotWorkerDotCluster bot={fullBot} home={home} /> : null}
      </div>
      {newBotOpen ? <LazyNewBotDialog open={newBotOpen} onOpenChange={setNewBotOpen} /> : null}
    </>
  )
}
