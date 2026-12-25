import React, { useState } from 'react'
import { GitBranchPlus, Pin, PinOff, Plus, Users } from 'lucide-react'
import { cn } from '@/lib/class-names'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { useTranslate } from '@/i18n/use-translate'
import type { Bot } from '../../../../../../shared/bot-types'
import { BotAvatar } from '@/components/bots/BotAvatar'

export type CompactAgentSessionMeta = {
  /** Non-default Git branch or isolated worktree label shown as a quiet secondary line. */
  branchSubtitle?: string | null
  /** Fallback readable workspace label when raw session title is empty or filtered. */
  workspaceTitle?: string | null
  /** The bot this workspace is handed to or made by, shown as a quiet ownership hint. */
  bot?: Bot | null
  isActiveWorktree?: boolean
  isChildWorktree?: boolean
  isPinned?: boolean
  onTogglePin?: () => void
  onStartRename?: () => void
  onJoinCollaborator?: () => void
  onCreateChildWorktree?: () => void
}

/** Quiet badge on a workspace handed to (or made by) a Bot, without turning the row into a card. */
export function CompactAgentBotBadge({ bot }: { bot: Bot }): React.JSX.Element {
  const t = useTranslate()
  return (
    <span
      data-bot-owned-badge=""
      className="inline-flex shrink-0 items-center"
      title={t('bots.workspaces.madeBy', 'Made by {{name}}', { name: bot.name })}
    >
      <BotAvatar bot={bot} className="size-3.5 rounded-sm border-0 text-[9px]" />
    </span>
  )
}

const stopEvent = (event: React.SyntheticEvent) => {
  event.stopPropagation()
}

export function CompactAgentRowHoverSlot({
  meta,
  restingSlot
}: {
  meta: CompactAgentSessionMeta
  restingSlot: React.ReactNode
}): React.JSX.Element {
  const [quickMenuOpen, setQuickMenuOpen] = useState(false)
  return (
    <span
      data-quick-actions-open={quickMenuOpen ? 'true' : undefined}
      className="inline-flex h-5 shrink-0 items-center justify-end"
    >
      <span
        className={cn(
          'inline-flex items-center',
          quickMenuOpen
            ? 'hidden'
            : 'can-hover:group-hover/compact-agent-row:hidden group-focus-within/compact-agent-row:hidden'
        )}
      >
        {restingSlot}
      </span>
      <span
        className={cn(
          'items-center',
          quickMenuOpen
            ? 'inline-flex'
            : 'hidden can-hover:group-hover/compact-agent-row:inline-flex group-focus-within/compact-agent-row:inline-flex'
        )}
      >
        <CompactAgentRowQuickActions meta={meta} onMenuOpenChange={setQuickMenuOpen} />
      </span>
    </span>
  )
}

export function CompactAgentRowQuickActions({
  meta,
  onMenuOpenChange
}: {
  meta: CompactAgentSessionMeta
  onMenuOpenChange?: (open: boolean) => void
}): React.JSX.Element | null {
  const t = useTranslate()
  const hasCreateMenu = Boolean(meta.onJoinCollaborator || meta.onCreateChildWorktree)
  if (!meta.onTogglePin && !hasCreateMenu) {
    return null
  }
  const pinLabel = meta.isPinned
    ? t('sidebar.quickActions.unpin', 'Unpin')
    : t('sidebar.quickActions.pin', 'Pin')

  return (
    <span
      data-compact-row-quick-actions=""
      className="inline-flex items-center gap-0.5"
      onClick={stopEvent}
      onMouseDown={stopEvent}
      onPointerDown={stopEvent}
    >
      {meta.onTogglePin ? (
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={pinLabel}
          title={pinLabel}
          data-compact-row-pin=""
          className="size-5 [--icon-control-target:1.25rem] [--icon-control-glyph:0.75rem] rounded-md text-muted-foreground hover:bg-card hover:text-foreground"
          onClick={(event) => {
            event.stopPropagation()
            meta.onTogglePin?.()
          }}
        >
          {meta.isPinned ? <PinOff className="size-3" /> : <Pin className="size-3" />}
        </Button>
      ) : null}
      {hasCreateMenu ? (
        <DropdownMenu modal={false} onOpenChange={onMenuOpenChange}>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={t('sidebar.quickActions.addAgent', 'Add collaborator or branch')}
              title={t('sidebar.quickActions.addAgent', 'Add collaborator or branch')}
              data-compact-row-add=""
              className="size-5 [--icon-control-target:1.25rem] [--icon-control-glyph:0.75rem] rounded-md text-muted-foreground hover:bg-card hover:text-foreground"
              onClick={stopEvent}
            >
              <Plus className="size-3" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" side="bottom" className="w-56" onClick={stopEvent}>
            {meta.onJoinCollaborator ? (
              <DropdownMenuItem
                data-quick-action="join-workspace"
                onSelect={() => meta.onJoinCollaborator?.()}
              >
                <Users className="size-3.5 text-muted-foreground" />
                <span className="flex min-w-0 flex-col">
                  <span className="text-xs font-medium text-foreground">
                    {t('sidebar.quickActions.joinWorkspace', 'Add collaborator to workspace')}
                  </span>
                  <span className="text-[11px] text-muted-foreground">
                    {t('sidebar.quickActions.joinWorkspaceDesc', 'Share current code and branch')}
                  </span>
                </span>
              </DropdownMenuItem>
            ) : null}
            {meta.onCreateChildWorktree ? (
              <DropdownMenuItem
                data-quick-action="child-worktree"
                onSelect={() => meta.onCreateChildWorktree?.()}
              >
                <GitBranchPlus className="size-3.5 text-muted-foreground" />
                <span className="flex min-w-0 flex-col">
                  <span className="text-xs font-medium text-foreground">
                    {t(
                      'sidebar.quickActions.childWorktree',
                      'Try another approach in child branch'
                    )}
                  </span>
                  <span className="text-[11px] text-muted-foreground">
                    {t(
                      'sidebar.quickActions.childWorktreeDesc',
                      'Isolated worktree, review and merge when ready'
                    )}
                  </span>
                </span>
              </DropdownMenuItem>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
    </span>
  )
}
