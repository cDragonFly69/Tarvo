import React from 'react'
import type {
  ActiveRightSidebarTab,
  ActivityBarPosition
} from '../../../../../shared/ui-chrome/ui-chrome-types'
import type { CheckStatus as CoarseCheckStatus } from '../../../../../shared/github/pull-requests/pull-request-types'
type CheckStatus = CoarseCheckStatus | 'cancelled'
import { cn } from '@/lib/class-names'
import { TooltipProvider } from '@/components/ui/tooltip'
import { ContextMenu, ContextMenuTrigger } from '@/components/ui/context-menu'
import { TopActivityOverflowMenu, type ActivityBarItem } from './activity-bar-buttons'
import type { TopActivityBarLayout } from './activity-bar-overflow'
import { SortableActivityButton } from './sortable-activity-button'
import { SortableContext, horizontalListSortingStrategy } from '@dnd-kit/sortable'

import { ActivityBarPositionMenu, useActivityBarContextPlugin } from './activity-bar-position-menu'
import {
  RIGHT_SIDEBAR_HEADER_NO_DRAG_CLASS_NAME,
  RIGHT_SIDEBAR_TOP_ACTIVITY_STRIP_CLASS_NAME,
  RIGHT_SIDEBAR_WINDOWS_TOP_ACTIVITY_STRIP_CLASS_NAME
} from '../layout/right-sidebar-titlebar-drag-regions'

export function RightSidebarTopActivityBar({
  hasDesktopWindowChrome,
  topActivityStripRef,
  topActivityLayout,
  effectiveTab,
  onSelectTab,
  checksStatus,
  closeButton,
  activityBarPosition,
  onChangeActivityBarPosition,
  arrangementItems,
  hiddenActiveItem,
  isBotPage = false
}: {
  arrangementItems: ActivityBarItem[]
  hiddenActiveItem?: ActivityBarItem
  isBotPage?: boolean
  hasDesktopWindowChrome: boolean
  topActivityStripRef: (node: HTMLDivElement | null) => void
  topActivityLayout: TopActivityBarLayout<ActivityBarItem>
  effectiveTab: ActiveRightSidebarTab
  onSelectTab: (tab: ActiveRightSidebarTab, fromKeyboard: boolean) => void
  checksStatus: CheckStatus | null
  closeButton: React.ReactNode
  activityBarPosition: ActivityBarPosition
  onChangeActivityBarPosition: (pos: ActivityBarPosition) => void
}): React.JSX.Element {
  const contextPlugin = useActivityBarContextPlugin()
  const tabRow = React.useRef<HTMLDivElement>(null)
  const previous = React.useRef<{ id: ActiveRightSidebarTab; left: number; width: number } | null>(
    null
  )
  React.useLayoutEffect(() => {
    const active = tabRow.current?.querySelector<HTMLElement>('[aria-current="page"]')
    const from = previous.current
    if (!active) {
      previous.current = null
      return
    }
    const { offsetLeft: left, offsetWidth: width } = active
    previous.current = { id: effectiveTab, left, width }
    if (
      !from ||
      from.id === effectiveTab ||
      !width ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return
    }
    const animation = active.animate?.(
      [
        { transform: `translateX(${from.left - left}px) scaleX(${from.width / width})` },
        { transform: 'none' }
      ],
      { pseudoElement: '::after', duration: 200, easing: 'cubic-bezier(.33,1,.68,1)' }
    )
    return () => animation?.cancel()
  }, [effectiveTab, topActivityLayout])
  const pillGap = 'gap-0.5'
  const tabs = (
    <SortableContext
      items={topActivityLayout.visibleItems.map((item) => item.id)}
      strategy={horizontalListSortingStrategy}
    >
      {topActivityLayout.visibleItems.map((item) => (
        <SortableActivityButton
          key={item.id}
          item={item}
          active={effectiveTab === item.id}
          onClick={(fromKeyboard) => onSelectTab(item.id, fromKeyboard)}
          layout="top"
          statusIndicator={item.id === 'checks' ? checksStatus : null}
          compact={topActivityLayout.compactIds.has(item.id)}
        />
      ))}
    </SortableContext>
  )
  const overflowItems = hiddenActiveItem
    ? [...topActivityLayout.overflowItems, hiddenActiveItem]
    : topActivityLayout.overflowItems
  const stripItemIds = new Set(topActivityLayout.visibleItems.map((item) => item.id))
  const overflowMenu = overflowItems.length > 0 && (
    <TopActivityOverflowMenu
      items={overflowItems}
      activeTab={effectiveTab}
      onSelect={onSelectTab}
      checksStatus={checksStatus}
      arrangementItems={arrangementItems}
      activityBarPosition={activityBarPosition}
      onChangeActivityBarPosition={onChangeActivityBarPosition}
      isBotPage={isBotPage}
      stripItemIds={stripItemIds}
    />
  )
  return (
    <ContextMenu>
      <div className="flex h-(--app-header-height) min-h-(--app-header-height) items-center overflow-hidden border-b border-border right-sidebar-header-inset right-sidebar-header-drag">
        {!hasDesktopWindowChrome && (
          <TooltipProvider>
            <ContextMenuTrigger
              asChild
              onContextMenu={contextPlugin.onContextMenu}
              onPointerDown={contextPlugin.onPointerDown}
            >
              <div
                ref={topActivityStripRef}
                className={RIGHT_SIDEBAR_TOP_ACTIVITY_STRIP_CLASS_NAME}
              >
                <div className={cn('flex min-w-0 shrink', RIGHT_SIDEBAR_HEADER_NO_DRAG_CLASS_NAME)}>
                  {/* Use More for overflow because this narrow titlebar also holds close/window controls. */}
                  <div
                    ref={tabRow}
                    className={cn('relative flex min-w-0 shrink items-center', pillGap)}
                  >
                    {tabs}
                  </div>
                  {overflowMenu}
                </div>
              </div>
            </ContextMenuTrigger>
            <div
              className={cn(
                'flex shrink-0 items-center pr-1',
                RIGHT_SIDEBAR_HEADER_NO_DRAG_CLASS_NAME
              )}
            >
              {closeButton}
            </div>
          </TooltipProvider>
        )}
        {hasDesktopWindowChrome && (
          <TooltipProvider>
            <div
              className={cn(
                'ml-auto flex shrink-0 items-center pr-1',
                RIGHT_SIDEBAR_HEADER_NO_DRAG_CLASS_NAME
              )}
            >
              {closeButton}
            </div>
          </TooltipProvider>
        )}
      </div>
      {hasDesktopWindowChrome && (
        <TooltipProvider>
          <ContextMenuTrigger
            asChild
            onContextMenu={contextPlugin.onContextMenu}
            onPointerDown={contextPlugin.onPointerDown}
          >
            <div
              ref={topActivityStripRef}
              className={RIGHT_SIDEBAR_WINDOWS_TOP_ACTIVITY_STRIP_CLASS_NAME}
            >
              {/* Keep navigation in the body so custom desktop titlebars remain visually native and uncrowded. */}
              <div
                ref={tabRow}
                className={cn('relative flex min-w-0 flex-1 shrink items-center', pillGap)}
              >
                {tabs}
              </div>
              {overflowMenu}
            </div>
          </ContextMenuTrigger>
        </TooltipProvider>
      )}
      <ActivityBarPositionMenu
        currentPosition={activityBarPosition}
        onChangePosition={onChangeActivityBarPosition}
        pluginKey={contextPlugin.pluginKey}
        itemId={contextPlugin.itemId}
        items={arrangementItems}
        isBotPage={isBotPage}
        stripItemIds={stripItemIds}
      />
    </ContextMenu>
  )
}
