import React, { useMemo, useState } from 'react'
import { Bot as BotIcon, CircleAlert, Loader2, MessageCircleQuestion } from 'lucide-react'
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
import {
  rankBotsForPreview,
  summarizeBotPreview
} from '../../../../shared/bots/bot-collapsed-preview'
import { SIDEBAR_NAV_DIMMED_ICON_CLASS_NAME } from '../sidebar/chrome/sidebar-nav-controls'
import { useBotPreviewFacts } from './BotCollapsedPreview'
import { openBotHomePanelFromSidebar } from './BotRow'
import { LazyNewBotDialog } from './lazy-bot-dialogs'
import { getHostKeyedBotSidebarEntries } from './bot-sidebar-entry-keys'

/**
 * Single-row grouped Bots entry in the top-left SidebarNav.
 * Clicking opens the primary Bot's main chat directly, with a compact status-dot cluster
 * summarizing active/attention bots without expanding worker trees into the sidebar.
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
  const preview = useMemo(() => summarizeBotPreview(facts), [facts])
  const ranked = useMemo(() => rankBotsForPreview(facts), [facts])

  const activeBot = useMemo(
    () =>
      rows.find(
        ({ bot }) =>
          activeWorkspaceId !== null &&
          activeWorkspaceId === folderWorkspaceKey(bot.folderWorkspaceId)
      )?.bot ?? null,
    [rows, activeWorkspaceId]
  )

  const primaryBot = activeBot ?? ranked[0]?.bot ?? bots[0] ?? null
  const isActive = activeBot !== null
  const failedCount = useMemo(
    () => facts.filter((fact) => fact.status === 'failed').length,
    [facts]
  )
  const needsYouCount = useMemo(
    () => facts.filter((fact) => fact.attention && fact.status !== 'failed').length,
    [facts]
  )
  const workingCount = preview.working
  const unreadCount = preview.unread
  const hasLiveStatus = failedCount > 0 || needsYouCount > 0 || workingCount > 0 || unreadCount > 0

  const statusTooltipLines = useMemo(() => {
    const lines: string[] = []
    if (needsYouCount > 0) {
      lines.push(
        t('bots.connectors.needYou', '{{count}} need you', {
          count: needsYouCount,
          defaultValue_one: '{{count}} needs you'
        })
      )
    }
    if (failedCount > 0) {
      lines.push(
        `${t('auto.components.AgentStateDot.failed', 'Failed')}${failedCount > 1 ? ` · ${failedCount}` : ''}`
      )
    }
    if (workingCount > 0) {
      lines.push(
        `${t('sidebar.cardSlot.working', 'Working')}${workingCount > 1 ? ` · ${workingCount}` : ''}`
      )
    }
    if (unreadCount > 0) {
      lines.push(`${t('bots.chats.unread', 'Unread')}${unreadCount > 1 ? ` · ${unreadCount}` : ''}`)
    }
    return lines
  }, [failedCount, needsYouCount, workingCount, unreadCount, t])

  const handleOpen = (): void => {
    if (!primaryBot) {
      setNewBotOpen(true)
      return
    }
    void openBotHomeTab(primaryBot)
    openBotHomePanelFromSidebar(primaryBot, () => onOpenBot?.())
  }

  return (
    <>
      <button
        type="button"
        data-sidebar-bots-entry=""
        onClick={handleOpen}
        aria-current={isActive ? 'page' : undefined}
        aria-label={t('bots.section.title', 'Bots')}
        className={cn(
          'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] font-medium tracking-tight transition-colors',
          isActive
            ? 'bg-worktree-sidebar-accent text-worktree-sidebar-accent-foreground'
            : 'text-worktree-sidebar-foreground/70 hover:bg-worktree-sidebar-foreground/8'
        )}
      >
        <BotIcon
          className={cn('size-4 shrink-0', !isActive && SIDEBAR_NAV_DIMMED_ICON_CLASS_NAME)}
          strokeWidth={isActive ? 2.1 : 1.75}
        />
        <span className="flex-1 truncate">{t('bots.section.title', 'Bots')}</span>
        {hasLiveStatus ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <span
                data-sidebar-bots-status=""
                className="inline-flex shrink-0 items-center gap-1.5"
              >
                {unreadCount > 0 ? (
                  <span
                    data-sidebar-bots-unread=""
                    className="inline-flex items-center gap-1"
                    aria-label={t('bots.chats.unread', 'Unread')}
                  >
                    <span className="size-2 shrink-0 rounded-full bg-blue-600" aria-hidden="true" />
                    {unreadCount > 1 ? (
                      <span className="text-[11px] font-medium leading-none tabular-nums text-blue-600 dark:text-blue-400">
                        {unreadCount}
                      </span>
                    ) : null}
                  </span>
                ) : null}
                {workingCount > 0 ? (
                  <span
                    data-sidebar-bots-working=""
                    className="inline-flex items-center gap-1"
                    aria-label={t('sidebar.cardSlot.working', 'Working')}
                  >
                    <Loader2
                      aria-hidden="true"
                      className="size-3.5 shrink-0 text-sky-500 motion-safe:animate-spin"
                    />
                    {workingCount > 1 ? (
                      <span className="text-[11px] font-medium leading-none tabular-nums text-sky-500">
                        {workingCount}
                      </span>
                    ) : null}
                  </span>
                ) : null}
                {needsYouCount > 0 ? (
                  <span
                    data-sidebar-bots-attention=""
                    className="inline-flex items-center gap-1"
                    aria-label={t('sidebar.cardSlot.needsYou', 'Needs you')}
                  >
                    <span className="relative inline-flex size-4 shrink-0 items-center justify-center rounded-full bg-amber-500/15 text-amber-500 motion-safe:animate-pulse">
                      <MessageCircleQuestion aria-hidden="true" className="size-3 shrink-0" />
                    </span>
                    {needsYouCount > 1 ? (
                      <span className="text-[11px] font-medium leading-none tabular-nums text-amber-500">
                        {needsYouCount}
                      </span>
                    ) : null}
                  </span>
                ) : null}
                {failedCount > 0 ? (
                  <span
                    data-sidebar-bots-failed=""
                    className="inline-flex items-center gap-1"
                    aria-label={t('auto.components.AgentStateDot.failed', 'Failed')}
                  >
                    <CircleAlert
                      aria-hidden="true"
                      className="size-3.5 shrink-0 text-destructive"
                    />
                    {failedCount > 1 ? (
                      <span className="text-[11px] font-medium leading-none tabular-nums text-destructive">
                        {failedCount}
                      </span>
                    ) : null}
                  </span>
                ) : null}
              </span>
            </TooltipTrigger>
            <TooltipContent side="right" sideOffset={6} className="max-w-60 whitespace-pre-line">
              {statusTooltipLines.join('\n')}
            </TooltipContent>
          </Tooltip>
        ) : bots.length > 0 ? (
          <span className="shrink-0 text-[11px] tabular-nums text-worktree-sidebar-foreground/45">
            {bots.length}
          </span>
        ) : null}
      </button>
      {newBotOpen ? <LazyNewBotDialog open={newBotOpen} onOpenChange={setNewBotOpen} /> : null}
    </>
  )
}
