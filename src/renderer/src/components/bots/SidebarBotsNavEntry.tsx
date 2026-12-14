import React, { useMemo, useState } from 'react'
import { Plus } from 'lucide-react'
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
import { openBotHomePanelFromSidebar } from './BotRow'
import { LazyNewBotDialog } from './lazy-bot-dialogs'
import { getHostKeyedBotSidebarEntries } from './bot-sidebar-entry-keys'

export type MinimalBotDotStatus = 'needs-you' | 'working' | null

/**
 * Single priority dot for each Bot row in the minimal sidebar list:
 * - amber dot when any item or worker needs user attention (`needs_you` / failed)
 * - blue dot when the bot or any dispatched worker is running
 * - none when idle
 */
export function resolveMinimalBotDotStatus(fact: {
  attention: boolean
  status: string
}): MinimalBotDotStatus {
  if (fact.attention || fact.status === 'failed') {
    return 'needs-you'
  }
  if (fact.status === 'working' || fact.status === 'monitoring') {
    return 'working'
  }
  return null
}

/**
 * Minimal Codex-style Bots section directly below the top Search bar:
 * - Lightweight header ("Bots" + "+ New bot" button supporting any Agent)
 * - 1 clean row per Bot (avatar + name + single priority status dot)
 * - Clicking a Bot opens its right-hand main stage directly without expanding workers into the sidebar
 */
export function SidebarBotsNavEntry({ onOpenBot }: { onOpenBot?: () => void }): React.JSX.Element {
  const t = useTranslate()
  const bots = useBots()
  const folderWorkspaces = useBotHomeWorkspaces(bots, [])
  const [newBotOpen, setNewBotOpen] = useState(false)

  const activeWorkspaceId = useAppStore((s) =>
    s.activeView === 'tasks' ||
    s.activeView === 'activity' ||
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
  const newBotLabel = t('bots.section.newBot', 'New bot')

  const handleOpenBot = (bot: Bot): void => {
    void openBotHomeTab(bot)
    openBotHomePanelFromSidebar(bot, () => onOpenBot?.())
  }

  return (
    <section
      aria-label={t('bots.section.title', 'Bots')}
      data-sidebar-bots-section=""
      className="flex flex-col gap-0.5 pt-1"
    >
      <div className="flex items-center justify-between px-2 py-0.5">
        <span className="select-none text-[11.5px] font-medium tracking-wide text-muted-foreground/85">
          {t('bots.section.title', 'Bots')}
        </span>
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              data-sidebar-new-bot=""
              onClick={() => setNewBotOpen(true)}
              aria-label={newBotLabel}
              className="inline-flex size-5 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-worktree-sidebar-foreground/8 hover:text-worktree-sidebar-foreground"
            >
              <Plus className="size-3.5" strokeWidth={2} aria-hidden="true" />
            </button>
          </TooltipTrigger>
          <TooltipContent side="right" sideOffset={6}>
            {newBotLabel}
          </TooltipContent>
        </Tooltip>
      </div>

      {facts.length === 0 ? (
        <button
          type="button"
          data-sidebar-bots-empty-create=""
          onClick={() => setNewBotOpen(true)}
          className="flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-[13px] text-muted-foreground transition-colors hover:bg-worktree-sidebar-foreground/8 hover:text-worktree-sidebar-foreground"
        >
          <Plus className="size-3.5 shrink-0 opacity-75" strokeWidth={1.75} aria-hidden="true" />
          <span className="truncate">{newBotLabel}</span>
        </button>
      ) : (
        <div className="flex flex-col gap-0.5" data-sidebar-bots-list="">
          {facts.map((fact) => {
            const { bot } = fact
            const isActive =
              activeWorkspaceId !== null &&
              activeWorkspaceId === folderWorkspaceKey(bot.folderWorkspaceId)
            const dotStatus = resolveMinimalBotDotStatus(fact)
            const dotLabel =
              dotStatus === 'needs-you'
                ? t('sidebar.cardSlot.needsYou', 'Needs you')
                : dotStatus === 'working'
                  ? t('sidebar.cardSlot.working', 'Working')
                  : null

            return (
              <button
                key={`${bot.hostId}:${bot.id}`}
                type="button"
                data-sidebar-bot-row={bot.id}
                onClick={() => handleOpenBot(bot)}
                aria-current={isActive ? 'page' : undefined}
                className={cn(
                  'group flex h-7.5 w-full items-center gap-2 rounded-md px-2 text-left text-[13px] font-medium tracking-tight transition-colors',
                  isActive
                    ? 'bg-worktree-sidebar-accent text-worktree-sidebar-accent-foreground'
                    : 'text-worktree-sidebar-foreground/80 hover:bg-worktree-sidebar-foreground/8 hover:text-worktree-sidebar-foreground'
                )}
              >
                <BotAvatar bot={bot} className="size-4 shrink-0 rounded-[4px]" />
                <span className="min-w-0 flex-1 truncate">{bot.name}</span>
                {dotStatus ? (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span
                        data-sidebar-bot-status-dot={dotStatus}
                        aria-label={dotLabel ?? undefined}
                        className={cn(
                          'size-2 shrink-0 rounded-full',
                          dotStatus === 'needs-you'
                            ? 'bg-amber-500 motion-safe:animate-pulse'
                            : 'bg-sky-500'
                        )}
                      />
                    </TooltipTrigger>
                    <TooltipContent side="right" sideOffset={6}>
                      {dotLabel}
                    </TooltipContent>
                  </Tooltip>
                ) : null}
              </button>
            )
          })}
        </div>
      )}

      {newBotOpen ? (
        <React.Suspense fallback={null}>
          <LazyNewBotDialog open={newBotOpen} onOpenChange={(open) => setNewBotOpen(open)} />
        </React.Suspense>
      ) : null}
    </section>
  )
}
