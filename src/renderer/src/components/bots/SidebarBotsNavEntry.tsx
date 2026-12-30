import React, { useMemo, useState } from 'react'
import { LayoutGrid, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/class-names'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { openBotHomeTab, useBotHomeWorkspaces, useBots } from '@/lib/bot-catalog'
import { useAppStore } from '@/store'
import { selectActiveBotGroupRoomId } from '@/lib/bot-group-catalog'
import {
  folderWorkspaceKey,
  getActiveSidebarWorkspaceId
} from '../../../../shared/workspace/identity/workspace-scope'
import type { Bot } from '../../../../shared/bot-types'
import { BotAvatar } from './BotAvatar'
import { useBotPreviewFacts } from './BotCollapsedPreview'
import { revealBotHome } from './BotHoverNeedsYou'
import { botErrorMessage } from './bot-presentation'
import { LazyNewBotDialog } from './lazy-bot-dialogs'
import { getHostKeyedBotSidebarEntries } from './bot-sidebar-entry-keys'
import { BotActivityIndicator } from './BotActivityIndicator'

const MAX_INLINE_BOTS = 4

/**
 * Minimal ChatGPT/Kettu-style Bots section directly below the New chat & Search actions:
 * - Whisper-quiet header ("Bots" + hover "+ New bot" button)
 * - Up to 4 slim transparent rows (avatar + name + activity cluster, no provider brand icon)
 * - Clean "All bots" entry row opening the right-hand Bots Directory page
 */
export function SidebarBotsNavEntry({ onOpenBot }: { onOpenBot?: () => void }): React.JSX.Element {
  const t = useTranslate()
  const bots = useBots()
  const folderWorkspaces = useBotHomeWorkspaces(bots, [])
  const [newBotOpen, setNewBotOpen] = useState(false)
  const isBotsViewActive = useAppStore((s) => s.activeView === 'bots')
  const openBotsPage = useAppStore((s) => s.openBotsPage)

  const activeWorkspaceId = useAppStore((s) =>
    s.activeView === 'tasks' ||
    s.activeView === 'activity' ||
    s.activeView === 'bots' ||
    selectActiveBotGroupRoomId(s) !== null
      ? null
      : getActiveSidebarWorkspaceId(s.activeWorkspaceKey, s.activeWorktreeId)
  )

  const rows = useMemo(
    () =>
      getHostKeyedBotSidebarEntries(bots, [], folderWorkspaces).flatMap((entry) =>
        entry.kind === 'bot' ? [entry] : []
      ),
    [bots, folderWorkspaces]
  )

  const facts = useBotPreviewFacts(rows)
  const visibleFacts = useMemo(() => {
    if (facts.length <= MAX_INLINE_BOTS) {
      return facts
    }
    const base = facts.slice(0, MAX_INLINE_BOTS)
    if (!activeWorkspaceId) {
      return base
    }
    const activeIndex = facts.findIndex(
      (fact) => folderWorkspaceKey(fact.bot.folderWorkspaceId) === activeWorkspaceId
    )
    if (activeIndex < MAX_INLINE_BOTS) {
      return base
    }
    return [...facts.slice(0, MAX_INLINE_BOTS - 1), facts[activeIndex]!]
  }, [facts, activeWorkspaceId])

  const hasMoreBots = facts.length > visibleFacts.length
  const newBotLabel = t('bots.section.newBot', 'New bot')
  const allBotsLabel = t('bots.directory.sidebarEntry', 'All bots')

  const handleOpenBot = (bot: Bot): void => {
    void openBotHomeTab(bot)
      .then((opened) => {
        if (opened) {
          revealBotHome()
          onOpenBot?.()
        }
      })
      .catch((error: unknown) => toast.error(botErrorMessage(error)))
  }

  return (
    <section
      aria-label={t('bots.section.title', 'Bots')}
      data-sidebar-bots-section=""
      className="flex flex-col gap-0.5 pt-2"
    >
      <div className="group/bots-header flex items-center justify-between px-2 py-0.5">
        <span className="select-none text-[11.5px] font-medium tracking-wide text-muted-foreground/80">
          {t('bots.section.title', 'Bots')}
        </span>
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              data-sidebar-new-bot=""
              onClick={() => setNewBotOpen(true)}
              aria-label={newBotLabel}
              className="inline-flex size-5 items-center justify-center rounded text-muted-foreground opacity-0 transition-opacity duration-150 hover:bg-worktree-sidebar-foreground/8 hover:text-worktree-sidebar-foreground group-hover/bots-header:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Plus className="size-3.5" strokeWidth={2} aria-hidden="true" />
            </button>
          </TooltipTrigger>
          <TooltipContent side="right" sideOffset={6}>
            {newBotLabel}
          </TooltipContent>
        </Tooltip>
      </div>

      {visibleFacts.length === 0 ? (
        <button
          type="button"
          data-sidebar-bots-empty-create=""
          onClick={() => setNewBotOpen(true)}
          className="flex h-8 w-full items-center gap-2 rounded-lg px-2 text-left text-[13.5px] text-muted-foreground transition-colors hover:bg-worktree-sidebar-foreground/[0.06] hover:text-worktree-sidebar-foreground"
        >
          <Plus className="size-3.5 shrink-0 opacity-75" strokeWidth={1.75} aria-hidden="true" />
          <span className="truncate">{newBotLabel}</span>
        </button>
      ) : (
        <div className="flex flex-col gap-0.5" data-sidebar-bots-list="">
          {visibleFacts.map((fact) => {
            const { bot } = fact
            const isActive =
              activeWorkspaceId !== null &&
              activeWorkspaceId === folderWorkspaceKey(bot.folderWorkspaceId)
            return (
              <button
                key={`${bot.hostId}:${bot.id}`}
                type="button"
                data-sidebar-bot-row={bot.id}
                onClick={() => handleOpenBot(bot)}
                aria-current={isActive ? 'page' : undefined}
                className={cn(
                  'group flex h-8 w-full min-w-0 items-center gap-2 rounded-lg px-2 text-left text-[13.5px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  isActive
                    ? 'bg-worktree-sidebar-accent text-worktree-sidebar-accent-foreground'
                    : 'text-worktree-sidebar-foreground/85 hover:bg-worktree-sidebar-foreground/[0.06] hover:text-worktree-sidebar-foreground'
                )}
              >
                <BotAvatar bot={bot} className="size-5 shrink-0 rounded-md" />
                <span data-sidebar-bot-name="" className="min-w-0 flex-1 truncate">
                  {bot.name}
                </span>
                <BotActivityIndicator
                  ownStatus={fact.own}
                  attention={fact.attention}
                  unread={fact.unread}
                  activeWorkerCount={fact.activeWorkerCount}
                  rolledStatus={fact.status}
                />
              </button>
            )
          })}
        </div>
      )}

      <button
        type="button"
        data-sidebar-bots-more-entry=""
        aria-current={isBotsViewActive ? 'page' : undefined}
        onClick={() => openBotsPage()}
        className={cn(
          'flex h-8 w-full min-w-0 items-center gap-2 rounded-lg px-2 text-left text-[13.5px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          isBotsViewActive
            ? 'bg-worktree-sidebar-accent text-worktree-sidebar-accent-foreground'
            : 'text-worktree-sidebar-foreground/75 hover:bg-worktree-sidebar-foreground/[0.06] hover:text-worktree-sidebar-foreground'
        )}
      >
        <LayoutGrid
          className="size-4 shrink-0 text-worktree-sidebar-foreground/65"
          strokeWidth={1.75}
          aria-hidden="true"
        />
        <span className="min-w-0 flex-1 truncate">{allBotsLabel}</span>
        {hasMoreBots ? (
          <span
            data-sidebar-bots-more-count=""
            className="shrink-0 text-[11px] font-normal tabular-nums text-muted-foreground/70"
          >
            {facts.length}
          </span>
        ) : null}
      </button>

      {newBotOpen ? (
        <React.Suspense fallback={null}>
          <LazyNewBotDialog open={newBotOpen} onOpenChange={(open) => setNewBotOpen(open)} />
        </React.Suspense>
      ) : null}
    </section>
  )
}
