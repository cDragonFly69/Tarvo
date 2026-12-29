import { RowActionsMenu } from '../../workspace-card/activity/CompactAgentRowQuickActions'
import { useCallback, useId, useState, useMemo } from 'react'
import { TavroChatDeleteMenuItem } from '@/components/agent/TavroChatDeleteMenuItem'
import type { TavroChatDeleteTarget } from '@/lib/agent-session/chat-deletion/tavro-chat-delete'
import { useAppStore } from '@/store'
import { selectWorktreesByRepo } from '@/store/workspaces/catalog/workspace-record-fields'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Bell, BellOff, CheckCheck, Pencil, Pin, PinOff, Unlink } from 'lucide-react'
import { cn } from '@/lib/class-names'
import { WorktreeRowOpenInSubMenu } from '../open/WorktreeRowOpenInSubMenu'
import { WorktreeDeveloperMenu } from '../open/WorktreeDeveloperMenu'
import { WorkspaceSleepMenuItems } from '../sleep/WorkspaceSleepMenuItems'
import { WorkspaceVmLifecycleMenuItems } from '../sleep/WorkspaceVmLifecycleMenuItems'
import { isEventTargetInsideCurrentTarget } from '../../workspace-card/controller/worktree-card-dom-events'
import { useTranslate } from '@/i18n/use-translate'
import type { WorktreeContextMenuModel } from './use-worktree-context-menu-model'
import { WorktreeStatusMenuItems } from '../../workspace-status/presentation/WorktreeStatusMenuItems'
import { WorktreeWslHostStartMenuItem } from '../../workspace-card/host/WorktreeWslHostStartMenuItem'
import { WorktreeContextMenuOverlays } from './WorktreeContextMenuOverlays'
import { WorktreeNotificationMuteMenuItem } from './WorktreeNotificationMuteMenuItem'
import { WslMovedWorkspaceUseHereMenuItem } from '@/components/wsl-move/WslMovedUseHereMenuItem'
import { WslMoveFolderWorkspaceMenuItem } from '@/components/wsl-move/WslMoveProjectMenuItem'
import { WorktreeContextMenuDeleteItems } from './WorktreeContextMenuDeleteItems'
import {
  WorktreeCopySubMenu,
  WorktreeLineageSubMenu,
  WorktreeProjectGroupSubMenu
} from './WorktreeContextMenuSubMenus'
import {
  WORKTREE_CONTEXT_MENU_SCOPE_ATTR,
  WorktreeContextMenuPortalScope,
  getWorkspaceAgentRowPaneKey,
  isOwnedWorktreeContextMenuPortal,
  shouldIgnoreNestedWorktreeContextMenuScope,
  shouldRevealWorktreeDeveloperMenu,
  shouldUseNativeContextMenu
} from './worktree-context-menu-policy'
import { CLOSE_ALL_CONTEXT_MENUS_EVENT } from '@/lib/overlay-interaction/close-all-context-menus'
import { WorktreeHandToBotMenuItem } from '@/components/bots/hand-to-bot/WorktreeHandToBotMenuItem'
import { worktreeAgentChatDeleteTarget } from './worktree-agent-chat-delete-target'

export default function WorktreeContextMenuView({ model }: { model: WorktreeContextMenuModel }) {
  const {
    children,
    contentClassName,
    contextMenuOpenedAtRef,
    contextWorkspaceStatus,
    deletingContext,
    deletingSubtree,
    developerMenuRevealed,
    effectiveSelectedWorktrees,
    folderWorkspaceId,
    handleAssignWorkspaceStatus,
    handleCloseAutoFocus,
    handleCloseTerminals,
    handleRemoveParentLink,
    handleRename,
    handleSleepSubtree,
    handleSleepSubtreeWithVm,
    handleTogglePin,
    handleToggleRead,
    showsUnread,
    hasAnyContextLineage,
    isDeleting,
    isMultiContext,
    lineageDescendantCount,
    menuOpen,
    menuPoint,
    onContextMenuSelect,
    repo,
    scopeRef,
    setContextWorktrees,
    setDeveloperMenuRevealed,
    setMenuOpenState,
    setMenuPoint,
    sleepLabel,
    sleepableWorktrees,
    subtreeSleepableWorktrees,
    suppressOpeningPointerEvent,
    worktree,
    workspaceStatuses
  } = model
  const t = useTranslate()
  const portalScope = useId()
  const [openedAgentRow, setOpenedAgentRow] = useState<{
    chat: TavroChatDeleteTarget | null
  } | null>(null)
  const [quickRow, setQuickRow] = useState<{
    id: string
    trigger: HTMLElement
    items: React.ReactNode
  } | null>(null)
  const closeMenu = useCallback(() => {
    setMenuOpenState(false)
    setQuickRow(null)
  }, [setMenuOpenState])
  const rowMenu = useMemo<React.ContextType<typeof RowActionsMenu>>(
    () => ({
      activeId: menuOpen ? quickRow?.id : undefined,
      close: closeMenu,
      open: (id, trigger, items) => {
        if (menuOpen && quickRow?.id === id) {
          closeMenu()
          return
        }
        const bounds = scopeRef.current?.getBoundingClientRect()
        if (!bounds) {
          return
        }
        const button = trigger.getBoundingClientRect()
        window.dispatchEvent(new Event(CLOSE_ALL_CONTEXT_MENUS_EVENT))
        contextMenuOpenedAtRef.current = null
        setDeveloperMenuRevealed(false)
        setOpenedAgentRow(null)
        setQuickRow({ id, trigger, items })
        setContextWorktrees([worktree])
        setMenuPoint({ x: button.left - bounds.left, y: button.bottom - bounds.top })
        setMenuOpenState(true)
      }
    }),
    [
      menuOpen,
      quickRow,
      closeMenu,
      scopeRef,
      contextMenuOpenedAtRef,
      setDeveloperMenuRevealed,
      setContextWorktrees,
      setMenuPoint,
      setMenuOpenState,
      worktree
    ]
  )
  const sleepItems = (
    <WorkspaceSleepMenuItems
      isMultiContext={isMultiContext}
      sleepLabel={sleepLabel}
      sleepDisabled={deletingContext || sleepableWorktrees.length === 0}
      descendantCount={lineageDescendantCount}
      subtreeSleepDisabled={deletingSubtree || subtreeSleepableWorktrees.length === 0}
      onSleep={handleCloseTerminals}
      onSleepSubtree={handleSleepSubtree}
    />
  )
  function openContextMenu(event: React.MouseEvent<HTMLDivElement>, fromPortal = false): void {
    setQuickRow(null)
    event.preventDefault()
    contextMenuOpenedAtRef.current = Date.now()
    window.dispatchEvent(new Event(CLOSE_ALL_CONTEXT_MENUS_EVENT))
    setDeveloperMenuRevealed(event.altKey)
    const paneKey = getWorkspaceAgentRowPaneKey(event.target)
    setOpenedAgentRow(
      paneKey === null
        ? null
        : { chat: worktreeAgentChatDeleteTarget(useAppStore.getState(), worktree, paneKey) }
    )
    setContextWorktrees(
      fromPortal ? [worktree] : (onContextMenuSelect?.(event) ?? effectiveSelectedWorktrees)
    )
    const bounds = event.currentTarget.getBoundingClientRect()
    setMenuPoint({ x: event.clientX - bounds.left, y: event.clientY - bounds.top })
    setMenuOpenState(true)
  }
  return (
    <div
      ref={scopeRef}
      className="relative"
      {...{ [WORKTREE_CONTEXT_MENU_SCOPE_ATTR]: 'worktree' }}
      onContextMenuCapture={(event) => {
        if (
          !isEventTargetInsideCurrentTarget(event.currentTarget, event.target) ||
          shouldUseNativeContextMenu(event.target) ||
          shouldIgnoreNestedWorktreeContextMenuScope(event.currentTarget, event.target)
        ) {
          return
        }
        openContextMenu(event)
      }}
      onContextMenu={(event) => {
        // Portaled rows let the hover's selected-text Copy handler capture first.
        if (
          !event.defaultPrevented &&
          isOwnedWorktreeContextMenuPortal(event.target, portalScope)
        ) {
          event.stopPropagation()
          openContextMenu(event, true)
        }
      }}
      onClickCapture={(event) => {
        suppressOpeningPointerEvent(event)
      }}
    >
      <WorktreeContextMenuPortalScope.Provider value={portalScope}>
        <RowActionsMenu.Provider value={rowMenu}>{children}</RowActionsMenu.Provider>
      </WorktreeContextMenuPortalScope.Provider>
      <DropdownMenu
        open={menuOpen}
        onOpenChange={(next) => (next ? setMenuOpenState(true) : closeMenu())}
        modal={false}
      >
        <DropdownMenuTrigger asChild>
          <button
            aria-hidden
            tabIndex={-1}
            className="pointer-events-none absolute size-px opacity-0"
            style={{ left: menuPoint.x, top: menuPoint.y }}
          />
        </DropdownMenuTrigger>
        <DropdownMenuContent
          className={cn('min-w-52', contentClassName)}
          sideOffset={0}
          align="start"
          onInteractOutside={(event) => {
            if (event.target instanceof Node && quickRow?.trigger.contains(event.target)) {
              event.preventDefault()
            }
          }}
          onPointerUpCapture={suppressOpeningPointerEvent}
          onPointerDownCapture={(event) => {
            if (event.button === 0) {
              contextMenuOpenedAtRef.current = null
            }
          }}
          onMouseUpCapture={suppressOpeningPointerEvent}
          onClickCapture={suppressOpeningPointerEvent}
          onCloseAutoFocus={handleCloseAutoFocus}
        >
          {quickRow && (
            <>
              {quickRow.items}
              <DropdownMenuSeparator />
            </>
          )}
          {/* Why: the highlighted card already names a single worktree. */}
          {isMultiContext && (
            <DropdownMenuLabel>
              {t('auto.components.sidebar.WorktreeContextMenu.workspaceSection', 'Workspace')}
            </DropdownMenuLabel>
          )}
          {!isMultiContext && <WorktreeWslHostStartMenuItem worktreeId={worktree.id} />}
          {isMultiContext ? (
            sleepItems
          ) : (
            <WorkspaceVmLifecycleMenuItems
              worktreeId={worktree.id}
              hasSleepableActivity={sleepableWorktrees.length > 0}
              disabled={
                deletingContext ||
                (deletingSubtree &&
                  subtreeSleepableWorktrees.some((target) => target.id !== worktree.id))
              }
              onSleep={handleCloseTerminals}
              hasActiveDescendants={subtreeSleepableWorktrees.some(
                (target) => target.id !== worktree.id
              )}
              onSleepSubtree={handleSleepSubtreeWithVm}
              sleepItems={sleepItems}
              replacesSleep={lineageDescendantCount === 0}
            />
          )}
          {!isMultiContext && (
            <DropdownMenuItem onSelect={handleToggleRead} disabled={isDeleting}>
              {showsUnread ? <BellOff className="size-3.5" /> : <Bell className="size-3.5" />}
              {showsUnread
                ? t('auto.components.sidebar.WorktreeContextMenu.8dacff1fe0', 'Mark Read')
                : t('auto.components.sidebar.WorktreeContextMenu.f50603c6b2', 'Mark Unread')}
            </DropdownMenuItem>
          )}
          {!isMultiContext && (
            <DropdownMenuItem
              disabled={isDeleting}
              onSelect={() => {
                const state = useAppStore.getState()
                for (const list of Object.values(selectWorktreesByRepo(state))) {
                  for (const item of list) {
                    if (item.isUnread) {
                      state.setWorkspaceUnreadByUser(item.id, false, item.hostId ?? 'local')
                    }
                  }
                }
              }}
            >
              <CheckCheck className="size-3.5" />
              {t('sidebar.contextMenu.markAllRead', 'Mark All Read')}
            </DropdownMenuItem>
          )}
          {!isMultiContext && (
            <WorktreeNotificationMuteMenuItem worktreeId={worktree.id} disabled={isDeleting} />
          )}
          {!quickRow && (!openedAgentRow || openedAgentRow.chat) && (
            <>
              {openedAgentRow?.chat ? (
                <TavroChatDeleteMenuItem
                  kind="dropdown"
                  target={openedAgentRow.chat}
                  label={t(
                    'auto.components.sidebar.WorktreeContextMenu.deleteAgent',
                    'Delete Agent'
                  )}
                />
              ) : (
                <WorktreeContextMenuDeleteItems model={model} />
              )}
              <DropdownMenuSeparator />
            </>
          )}
          {!isMultiContext && (
            <>
              <DropdownMenuItem onSelect={handleRename} disabled={isDeleting}>
                <Pencil className="size-3.5" />
                {t('auto.components.sidebar.WorktreeContextMenu.editDetails', 'Edit Details…')}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={handleTogglePin} disabled={isDeleting}>
                {worktree.isPinned ? <PinOff className="size-3.5" /> : <Pin className="size-3.5" />}
                {worktree.isPinned
                  ? t('auto.components.sidebar.WorktreeContextMenu.697d0f6e1b', 'Unpin')
                  : t('auto.components.sidebar.WorktreeContextMenu.3baa7d6507', 'Pin')}
              </DropdownMenuItem>
            </>
          )}
          <WorktreeStatusMenuItems
            contextWorkspaceStatus={contextWorkspaceStatus}
            deletingContext={deletingContext}
            isMultiContext={isMultiContext}
            onAssignWorkspaceStatus={handleAssignWorkspaceStatus}
            workspaceStatuses={workspaceStatuses}
          />
          {!isMultiContext && (
            <WorktreeHandToBotMenuItem worktree={worktree} disabled={isDeleting} />
          )}
          {!isMultiContext && (
            <>
              <DropdownMenuSeparator />
              <WorktreeRowOpenInSubMenu
                worktree={worktree}
                connectionId={repo?.connectionId ?? null}
                disabled={isDeleting}
              />
              <WorktreeCopySubMenu model={model} />
              <WorktreeLineageSubMenu model={model} />
              <WorktreeProjectGroupSubMenu model={model} />
              {folderWorkspaceId ? (
                <WslMoveFolderWorkspaceMenuItem folderWorkspaceId={folderWorkspaceId} />
              ) : null}
              <WslMovedWorkspaceUseHereMenuItem worktree={worktree} />
            </>
          )}
          {isMultiContext && hasAnyContextLineage ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={handleRemoveParentLink} disabled={deletingContext}>
                <Unlink className="size-3.5" />
                {t('auto.components.sidebar.WorktreeContextMenu.579b1a8e61', 'Remove from Parent')}
              </DropdownMenuItem>
            </>
          ) : null}
          {shouldRevealWorktreeDeveloperMenu({ developerMenuRevealed, isMultiContext }) ? (
            <>
              <DropdownMenuSeparator />
              <WorktreeDeveloperMenu worktreeId={worktree.id} disabled={isDeleting} />
            </>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      <WorktreeContextMenuOverlays model={model} />
    </div>
  )
}
