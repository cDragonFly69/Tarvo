import React, { useState } from 'react'
import { Bot as BotIcon, Plus } from 'lucide-react'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { getActiveSidebarWorkspaceId } from '../../../../shared/workspace/identity/workspace-scope'
import { BotAvatar } from './BotAvatar'
import { revealBotHome } from './BotHoverNeedsYou'
import { useBotForWorkspace } from './bot-workspace'
import { LazyNewBotDialog } from './lazy-bot-dialogs'
import { openBotFromNavigation, pickBotToReturnTo } from './open-bot-from-navigation'
import { useListedBotFacts } from './use-listed-bot-facts'

const MAX_FACES = 3

/** All bots in one row: it returns to the last one, and the chat's title switches between them. */
export function SidebarBotsNavEntry({ onOpenBot }: { onOpenBot?: () => void }): React.JSX.Element {
  const t = useTranslate()
  const facts = useListedBotFacts()
  const [newBotOpen, setNewBotOpen] = useState(false)
  const activeWorkspaceId = useAppStore((s) =>
    s.activeView === 'terminal'
      ? getActiveSidebarWorkspaceId(s.activeWorkspaceKey, s.activeWorktreeId)
      : null
  )
  const onBotPage = useBotForWorkspace(activeWorkspaceId) !== null
  const isBotsViewActive = useAppStore((s) => s.activeView === 'bots')
  const active = onBotPage || isBotsViewActive
  const needsYou = facts.some((fact) => fact.attention)
  const label = t('bots.section.title', 'Bots')
  const newBotLabel = t('bots.section.newBot', 'New bot')

  const open = async (): Promise<void> => {
    const bot = pickBotToReturnTo(facts.map((fact) => fact.bot))
    if (!bot) {
      setNewBotOpen(true)
      return
    }
    if (await openBotFromNavigation(bot)) {
      revealBotHome()
      onOpenBot?.()
    }
  }

  return (
    <div data-sidebar-bots-section="" className="group/bots relative">
      <button
        type="button"
        data-sidebar-bots-entry=""
        aria-current={active ? 'page' : undefined}
        onClick={() => void open()}
        className={cn(
          'flex h-8 w-full min-w-0 items-center gap-2 rounded-lg px-2.5 text-left text-[13.5px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-worktree-sidebar-ring',
          active
            ? 'bg-worktree-sidebar-accent text-worktree-sidebar-accent-foreground'
            : 'text-worktree-sidebar-foreground/85 hover:bg-worktree-sidebar-foreground/[0.06] hover:text-worktree-sidebar-foreground'
        )}
      >
        <BotIcon
          className="size-4 shrink-0 text-worktree-sidebar-foreground/70"
          strokeWidth={1.75}
          aria-hidden="true"
        />
        <span className="min-w-0 flex-1 truncate">{facts.length > 0 ? label : newBotLabel}</span>
        {needsYou ? (
          <span
            role="img"
            data-sidebar-bots-needs-you=""
            aria-label={t('sidebar.cardSlot.needsYou', 'Needs you')}
            className="size-2 shrink-0 rounded-full bg-agent-question"
          />
        ) : null}
        <span
          aria-hidden
          className="flex shrink-0 -space-x-1.5 transition-opacity can-hover:group-hover/bots:opacity-0"
        >
          {facts.slice(0, MAX_FACES).map(({ bot }) => (
            <BotAvatar
              key={`${bot.hostId}:${bot.id}`}
              bot={bot}
              className="size-[18px] rounded-md text-3xs ring-2 ring-worktree-sidebar"
            />
          ))}
        </span>
      </button>
      {facts.length > 0 ? (
        <button
          type="button"
          data-sidebar-new-bot=""
          onClick={() => setNewBotOpen(true)}
          aria-label={newBotLabel}
          title={newBotLabel}
          className="absolute inset-y-1 right-1.5 grid w-6 place-items-center rounded-md text-muted-foreground opacity-0 transition-opacity hover:bg-worktree-sidebar-foreground/8 hover:text-worktree-sidebar-foreground focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring can-hover:group-hover/bots:opacity-100"
        >
          <Plus className="size-3.5" strokeWidth={2} aria-hidden="true" />
        </button>
      ) : null}
      {newBotOpen ? (
        <React.Suspense fallback={null}>
          <LazyNewBotDialog open={newBotOpen} onOpenChange={setNewBotOpen} />
        </React.Suspense>
      ) : null}
    </div>
  )
}
