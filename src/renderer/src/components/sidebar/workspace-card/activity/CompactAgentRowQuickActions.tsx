import React, { useState } from 'react'
import { Archive, Ellipsis, GitBranch, Pencil, Pin, PinOff, Users } from 'lucide-react'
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

export const RowActionsMenu = React.createContext<{
  activeId?: string
  close: () => void
  open: (id: string, trigger: HTMLElement, items: React.ReactNode) => void
} | null>(null)

export type CompactAgentSessionMeta = {
  onRemoveWorkspace?: () => void
  onCloseSession?: (tabId: string, paneKey: string) => void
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
  tabId,
  paneKey,
  restingSlot,
  highlighted = false
}: {
  meta: CompactAgentSessionMeta
  tabId: string
  paneKey: string
  restingSlot: React.ReactNode
  highlighted?: boolean
}): React.JSX.Element {
  const [localOpen, setQuickMenuOpen] = useState(false)
  const menu = React.useContext(RowActionsMenu)
  const quickMenuOpen = localOpen || menu?.activeId === paneKey
  return (
    <span
      data-quick-actions-open={quickMenuOpen ? 'true' : undefined}
      className="inline-flex h-5 shrink-0 items-center justify-end"
    >
      <span
        data-compact-resting-slot=""
        className={cn(
          'inline-flex items-center transition-opacity duration-150',
          quickMenuOpen
            ? 'opacity-0'
            : 'opacity-100 can-hover:group-hover/compact-agent-row:opacity-0 group-focus-within/compact-agent-row:opacity-0'
        )}
      >
        {restingSlot}
      </span>
      <span
        data-compact-hover-actions-overlay=""
        className={cn(
          'absolute inset-y-0 right-1.5 z-10 inline-flex items-center pl-6 transition-opacity duration-150 bg-gradient-to-l to-transparent',
          highlighted
            ? 'from-[var(--worktree-sidebar-active,var(--worktree-sidebar-accent))] via-[var(--worktree-sidebar-active,var(--worktree-sidebar-accent))]'
            : 'from-worktree-sidebar via-worktree-sidebar/95 can-hover:group-hover/compact-agent-row:from-worktree-sidebar-accent can-hover:group-hover/compact-agent-row:via-worktree-sidebar-accent/95 group-focus-within/compact-agent-row:from-worktree-sidebar-accent group-focus-within/compact-agent-row:via-worktree-sidebar-accent/95',
          quickMenuOpen
            ? 'pointer-events-auto opacity-100'
            : 'pointer-events-none opacity-0 can-hover:group-hover/compact-agent-row:pointer-events-auto can-hover:group-hover/compact-agent-row:opacity-100 group-focus-within/compact-agent-row:pointer-events-auto group-focus-within/compact-agent-row:opacity-100'
        )}
      >
        <CompactAgentRowQuickActions
          tabId={tabId}
          paneKey={paneKey}
          meta={meta}
          onMenuOpenChange={setQuickMenuOpen}
        />
      </span>
    </span>
  )
}

export function CompactAgentRowQuickActions({
  meta,
  tabId,
  paneKey,
  onMenuOpenChange
}: {
  meta: CompactAgentSessionMeta
  tabId: string
  paneKey: string
  onMenuOpenChange?: (open: boolean) => void
}) {
  const t = useTranslate()
  const menu = React.useContext(RowActionsMenu)
  const withMenuClose = (action?: () => void) => () => {
    if (menu?.activeId === paneKey) {
      menu.close()
    }
    action?.()
  }
  const pinLabel = meta.isPinned
    ? t('sidebar.quickActions.unpin', 'Unpin')
    : t('sidebar.quickActions.pin', 'Pin')
  const branch = t('workspaceBar.branch', 'Create a child branch workspace')
  const more = t('workspaceBar.more', 'More actions')
  const archive = meta.onCloseSession
    ? t('workspaceBar.closeSession', 'Close session')
    : t('workspaceBar.remove', 'Remove workspace…')
  const buttonClass = 'size-6 [--icon-control-target:1.5rem] [--icon-control-glyph:0.875rem]'
  const items = (
    <>
      {!menu && meta.onStartRename && (
        <DropdownMenuItem onSelect={meta.onStartRename}>
          <Pencil className="size-3.5" />
          {t('workspaceBar.rename', 'Rename workspace')}
        </DropdownMenuItem>
      )}
      {meta.onJoinCollaborator && (
        <DropdownMenuItem onSelect={meta.onJoinCollaborator}>
          <Users className="size-3.5" />
          {t('sidebar.quickActions.joinWorkspace', 'Add collaborator to workspace')}
        </DropdownMenuItem>
      )}
      {meta.onCreateChildWorktree && (
        <DropdownMenuItem onSelect={meta.onCreateChildWorktree}>
          <GitBranch className="size-3.5 text-callout-important" />
          {branch}
        </DropdownMenuItem>
      )}
    </>
  )
  const trigger = (
    <Button
      type="button"
      variant="muted-field-icon"
      size="icon-xs"
      title={more}
      aria-label={more}
      aria-haspopup="menu"
      aria-expanded={menu ? menu.activeId === paneKey : undefined}
      className={buttonClass}
      onClick={menu ? (event) => menu.open(paneKey, event.currentTarget, items) : undefined}
    >
      <Ellipsis className="size-3.5" />
    </Button>
  )
  return (
    <span
      data-compact-row-quick-actions=""
      className="inline-flex items-center gap-0.5"
      onClick={stopEvent}
      onDoubleClick={stopEvent}
      onKeyDown={stopEvent}
      onMouseDown={stopEvent}
      onPointerDown={stopEvent}
    >
      {meta.onCreateChildWorktree && (
        <Button
          type="button"
          variant="muted-field-icon"
          size="icon-xs"
          title={branch}
          aria-label={branch}
          className={buttonClass}
          onClick={withMenuClose(meta.onCreateChildWorktree)}
        >
          <GitBranch className="size-3.5 text-callout-important" />
        </Button>
      )}
      {menu ? (
        trigger
      ) : (
        <DropdownMenu modal={false} onOpenChange={onMenuOpenChange}>
          <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            {items}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {meta.onTogglePin && (
        <Button
          type="button"
          variant={meta.isPinned ? 'secondary' : 'muted-field-icon'}
          size="icon-xs"
          aria-label={pinLabel}
          title={pinLabel}
          aria-pressed={Boolean(meta.isPinned)}
          data-compact-row-pin=""
          className={buttonClass}
          onClick={withMenuClose(meta.onTogglePin)}
        >
          {meta.isPinned ? <PinOff className="size-3.5" /> : <Pin className="size-3.5" />}
        </Button>
      )}
      {(meta.onRemoveWorkspace || meta.onCloseSession) && (
        <Button
          type="button"
          variant="muted-field-icon"
          size="icon-xs"
          aria-label={archive}
          title={archive}
          className={buttonClass}
          onClick={withMenuClose(
            meta.onCloseSession
              ? () => meta.onCloseSession?.(tabId, paneKey)
              : meta.onRemoveWorkspace
          )}
        >
          <Archive className="size-3.5" />
        </Button>
      )}
    </span>
  )
}
