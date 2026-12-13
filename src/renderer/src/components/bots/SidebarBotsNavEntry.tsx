import React, { useMemo, useState } from 'react'
import { Bot as BotIcon } from 'lucide-react'
import { cn } from '@/lib/class-names'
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
  const activeCount = preview.attention + preview.working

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
        {activeCount > 0 ? (
          <span
            className="inline-flex shrink-0 items-center gap-1 rounded-full border border-worktree-sidebar-border/80 bg-background/80 px-1.5 py-0.5 text-[11px] font-medium leading-none tabular-nums text-muted-foreground"
            title={t('bots.section.summaryShort', '{{attention}} need you · {{working}} working', {
              attention: preview.attention,
              working: preview.working
            })}
          >
            {preview.attention > 0 ? (
              <span aria-hidden className="size-1.5 rounded-full bg-agent-question" />
            ) : null}
            {preview.working > 0 ? (
              <span aria-hidden className="size-1.5 rounded-full bg-agent-working" />
            ) : null}
            <span>{activeCount}</span>
          </span>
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
