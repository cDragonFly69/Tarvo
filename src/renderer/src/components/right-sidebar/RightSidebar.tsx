import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useCompactTopBar } from '../tab-bar/workspace-bar/use-compact-top-bar'
import { isQuietActivityItem, showCompactTab } from './activity-bar/quiet-activity-items'
import { SidebarToggleIcon } from '@/components/icons/SidebarToggleIcon'
import { useAppStore } from '@/store/index'
import { cn } from '@/lib/class-names'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider } from '@/components/ui/tooltip'
import { ContextMenu, ContextMenuTrigger } from '@/components/ui/context-menu'
import { DndContext, PointerSensor, useSensor, useSensors, closestCenter } from '@dnd-kit/core'
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { getTopActivityBarLayout } from './activity-bar/activity-bar-overflow'
import { measureTabTitle } from './right-sidebar-tab-title-width'
import { keepPaneFocusPressProps } from '@/lib/overlay-interaction/focus-keeping-press'
import { TopActivityOverflowMenu } from './activity-bar/activity-bar-buttons'
import { SortableActivityButton } from './activity-bar/sortable-activity-button'
import {
  activityOrderForPage,
  arrangeActivityItems,
  moveStripActivity,
  reorderActivityOrders
} from './activity-bar/activity-bar-arrangement'
import { getActiveChecksStatus } from './checks-panel/status/active-checks-status'
import { useShortcutLabel } from '@/lib/keyboard/useShortcutLabel'
import {
  RIGHT_SIDEBAR_MIN_WIDTH,
  RIGHT_SIDEBAR_SIDE_ACTIVITY_BAR_WIDTH as ACTIVITY_BAR_SIDE_WIDTH
} from './layout/right-sidebar-width'
import { useRightSidebarPanelSizing } from './layout/use-right-sidebar-panel-sizing'
import { useTranslate } from '@/i18n/use-translate'
import { useUiLanguageRevision } from '@/i18n/use-ui-language-revision'
import { RightSidebarPanelContent } from './right-sidebar-panel-content'
import { useMeasuredWidth } from './layout/right-sidebar-measured-width'
import { RightSidebarGutterResizeProvider } from './layout/right-sidebar-gutter-resize'
import {
  RightSidebarCollapsedEdgeHandle,
  RightSidebarOpenResizeHandle
} from './layout/RightSidebarResizeHandles'
import {
  isPairedWebClientWindow,
  shouldRenderDesktopWindowChrome
} from '@/app-shell/chrome/desktop-window-chrome'
import { getRendererAppPlatform } from '@/app-shell/platform/renderer-app-platform'
import {
  ActivityBarPositionMenu,
  useActivityBarContextPlugin
} from './activity-bar/activity-bar-position-menu'
import { RightSidebarTopActivityBar } from './activity-bar/right-sidebar-top-activity-bar'
import { cancelActivityBarFocusHandoff } from './activity-bar/activity-bar-focus-handoff'
import { activityBarDragAnnouncements } from './activity-bar/activity-bar-drag-announcements'
import {
  RIGHT_SIDEBAR_TOP_ACTIVITY_STRIP_PADDING,
  RIGHT_SIDEBAR_WINDOWS_TOP_ACTIVITY_STRIP_PADDING
} from './layout/right-sidebar-titlebar-drag-regions'
import { useRightSidebarActivityItems } from './activity-bar/use-right-sidebar-activity-items'
import { useRightSidebarTabRouting } from './activity-bar/use-right-sidebar-tab-routing'
import { useRightSidebarVaultFocus } from './activity-bar/use-right-sidebar-vault-focus'
import { useBotPanelMemory } from '../bots/use-bot-panel-memory'
import { selectWorktreeCreationSurfaceShown } from '@/lib/workspace/creation/worktree-creation-surface'

function RightSidebarInner({ footer }: { footer?: React.ReactNode }): React.JSX.Element {
  const t = useTranslate()
  const contextPlugin = useActivityBarContextPlugin()
  useUiLanguageRevision()
  useBotPanelMemory()
  const hasDesktopWindowChrome = shouldRenderDesktopWindowChrome({
    platform: getRendererAppPlatform(),
    isWebClient: isPairedWebClientWindow()
  })
  const rightSidebarShortcut = useShortcutLabel('sidebar.right.toggle')
  const rightSidebarOpen = useAppStore((s) => s.rightSidebarOpen)
  const toggleRightSidebar = useAppStore((s) => s.toggleRightSidebar)
  // Creation keeps the prior worktree active until handoff, so its panels would show that worktree.
  const creatingWorktree = useAppStore(selectWorktreeCreationSurfaceShown)
  const checksStatus = useAppStore((s) =>
    s.rightSidebarOpen && !creatingWorktree ? getActiveChecksStatus(s) : null
  )
  const activityBarPosition = useAppStore((s) => s.activityBarPosition)
  const setActivityBarPosition = useAppStore((s) => s.setActivityBarPosition)
  const [topActivityStripWidth, setTopActivityStripWidth] = useState<number | null>(null)
  const {
    visibleItems: allItems,
    activeFolderWorkspaceKey,
    pluginSystemEnabled,
    pluginFetchStatus,
    installedPluginTabKeys,
    isBotPage
  } = useRightSidebarActivityItems({ rightSidebarOpen })
  const compactTopBar = useCompactTopBar()
  const requested = useAppStore((s) => s.rightSidebarTab)
  const linked = useAppStore((s) => {
    const tree = s.activeWorktreeId && s.getKnownWorktreeById(s.activeWorktreeId)
    return Boolean(
      tree &&
      (tree.linkedPR ||
        tree.linkedGitLabMR ||
        tree.linkedBitbucketPR ||
        tree.linkedAzureDevOpsPR ||
        tree.linkedGiteaPR)
    )
  })
  const hasReview = linked || checksStatus !== null
  const availableItems = useMemo(
    () =>
      compactTopBar
        ? allItems.filter(({ id }) => showCompactTab(id, requested, hasReview))
        : allItems,
    [allItems, compactTopBar, requested, hasReview]
  )
  const { effectiveTab, selectActivityTab } = useRightSidebarTabRouting({
    visibleItems: availableItems,
    activeFolderWorkspaceKey,
    pluginSystemEnabled,
    pluginFetchStatus,
    installedPluginTabKeys,
    isBotPage
  })

  const order = useAppStore((s) => s.activityBarOrder)
  const botOrder = useAppStore((s) => s.activityBarBotOrder)
  const hidden = useAppStore((s) => s.activityBarHidden)
  const setOrder = useAppStore((s) => s.setActivityBarOrder)
  const setBotOrder = useAppStore((s) => s.setActivityBarBotOrder)
  const orderedItems = useMemo(
    () =>
      arrangeActivityItems(availableItems, activityOrderForPage({ order, botOrder }, isBotPage)),
    [availableItems, order, botOrder, isBotPage]
  )
  const visibleItems = useMemo(
    () => orderedItems.filter((item) => !hidden.includes(item.id) || !item.pluginKey),
    [orderedItems, hidden]
  )
  const hiddenActiveItem = orderedItems.find(
    (item) => item.id === effectiveTab && hidden.includes(item.id) && item.pluginKey
  )
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }))
  useEffect(() => cancelActivityBarFocusHandoff, [])

  const { focusVaultSearch, setFocusVaultSearch } = useRightSidebarVaultFocus({
    rightSidebarOpen,
    creatingWorktree,
    effectiveTab
  })

  const activityBarSideWidth = activityBarPosition === 'side' ? ACTIVITY_BAR_SIDE_WIDTH : 0
  const {
    containerRef,
    isResizing,
    isSnapTransitioning,
    renderedRightSidebarWidth,
    onResizeStart,
    handleResetWidth
  } = useRightSidebarPanelSizing({
    rightSidebarOpen,
    activityBarSideWidth
  })
  const topActivityStripRef = useMeasuredWidth(setTopActivityStripWidth)
  const resizeHandleRef = useRef<HTMLDivElement | null>(null)
  const gutterHoverOwnerRef = useRef<HTMLElement | null>(null)
  const onResizeStartRef = useRef(onResizeStart)
  useLayoutEffect(() => {
    onResizeStartRef.current = onResizeStart
  })
  // Stable, so the panels below never re-render for the resize callback's width-dependent identity.
  const gutterResize = useMemo(
    () => ({
      startResize: (event: React.MouseEvent) => onResizeStartRef.current(event),
      containerRef,
      handleRef: resizeHandleRef,
      hoverOwnerRef: gutterHoverOwnerRef
    }),
    [containerRef]
  )

  const [hasOpened, setHasOpened] = useState(rightSidebarOpen)
  if (rightSidebarOpen && !hasOpened) {
    setHasOpened(true)
  }
  const panelContent =
    hasOpened || rightSidebarOpen ? (
      <div
        className="flex flex-col flex-1 min-h-0 overflow-hidden scrollbar-sleek-parent"
        inert={!rightSidebarOpen || undefined}
        aria-hidden={!rightSidebarOpen || undefined}
      >
        {creatingWorktree ? (
          <div className="flex flex-1 items-center justify-center px-4 text-center text-[11px] text-muted-foreground">
            {t(
              'auto.components.right.sidebar.index.creatingWorkspace',
              'Available when the workspace is ready'
            )}
          </div>
        ) : (
          // Keep panels mounted across worktree switches; remounts caused Windows IPC storms and multi-second freezes.
          <RightSidebarGutterResizeProvider value={gutterResize}>
            <RightSidebarPanelContent
              effectiveTab={effectiveTab}
              rightSidebarOpen={rightSidebarOpen}
              focusVaultSearch={focusVaultSearch}
              onVaultSearchFocusHandled={() => setFocusVaultSearch(false)}
            />
          </RightSidebarGutterResizeProvider>
        )}
      </div>
    ) : null

  const topActivityLayout = useMemo(() => {
    const quiet = compactTopBar
      ? visibleItems.filter((item) => isQuietActivityItem(item, effectiveTab))
      : []
    const layout = getTopActivityBarLayout(
      visibleItems.filter((item) => !quiet.includes(item)),
      topActivityStripWidth,
      effectiveTab,
      hasDesktopWindowChrome
        ? RIGHT_SIDEBAR_WINDOWS_TOP_ACTIVITY_STRIP_PADDING
        : RIGHT_SIDEBAR_TOP_ACTIVITY_STRIP_PADDING,
      measureTabTitle,
      quiet.length > 0 || Boolean(hiddenActiveItem)
    )
    return { ...layout, overflowItems: [...layout.overflowItems, ...quiet] }
  }, [
    visibleItems,
    topActivityStripWidth,
    effectiveTab,
    hasDesktopWindowChrome,
    hiddenActiveItem,
    compactTopBar
  ])

  const sideActivityBarIcons = visibleItems.map((item) => (
    <SortableActivityButton
      key={item.id}
      item={item}
      layout="side"
      active={effectiveTab === item.id}
      onClick={(fromKeyboard) => selectActivityTab(item.id, fromKeyboard)}
      statusIndicator={item.id === 'checks' ? checksStatus : null}
    />
  ))

  const closeButton = rightSidebarOpen ? (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="titlebar"
          size="icon-sm"
          className="mr-1"
          onClick={toggleRightSidebar}
          {...keepPaneFocusPressProps}
          aria-label={t('auto.components.right.sidebar.index.e8e2e4ce74', 'Toggle right sidebar')}
        >
          <SidebarToggleIcon side="right" size={16} />
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom" sideOffset={6}>
        {t('auto.components.right.sidebar.index.9fffaf17c1', 'Toggle right sidebar ({{value0}})', {
          value0: rightSidebarShortcut
        })}
      </TooltipContent>
    </Tooltip>
  ) : null

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      modifiers={[
        (args) => ({ ...args.transform, ...(activityBarPosition === 'top' ? { y: 0 } : { x: 0 }) })
      ]}
      accessibility={{ announcements: activityBarDragAnnouncements(orderedItems, t) }}
      onDragEnd={({ active, over }) => {
        if (!over || active.id === over.id) {
          return
        }
        // The strip's sortable tabs reorder among their strip slots; tabs under More follow in order.
        const strip = activityBarPosition === 'top' ? topActivityLayout.visibleItems : visibleItems
        const next = moveStripActivity(
          visibleItems.map((item) => item.id),
          new Set(strip.map((item) => item.id)),
          String(active.id),
          String(over.id)
        )
        if (next) {
          const orders = reorderActivityOrders({ order, botOrder }, isBotPage, next)
          if (isBotPage) {
            setBotOrder(orders.botOrder)
          } else {
            setOrder(orders.order)
          }
        }
      }}
    >
      {!rightSidebarOpen && (
        <RightSidebarCollapsedEdgeHandle
          isResizing={isResizing}
          label={t(
            'auto.components.right.sidebar.index.expandFromEdge',
            'Drag to expand right sidebar'
          )}
          onResizeStart={onResizeStart}
        />
      )}
      <div
        ref={containerRef}
        data-sidebar-animated=""
        className={cn(
          'relative flex-shrink-0 flex flex-row',
          (!isResizing || isSnapTransitioning) &&
            'transition-[width] duration-150 ease-[cubic-bezier(0.2,0,0,1)] motion-reduce:transition-none',
          // Allow the open resize handle to overflow; at width zero, clip mounted content and icons.
          rightSidebarOpen ? 'overflow-visible' : 'overflow-hidden'
        )}
        style={{ contain: 'layout style' }}
      >
        {rightSidebarOpen && (
          <RightSidebarOpenResizeHandle
            handleRef={resizeHandleRef}
            isResizing={isResizing}
            label={t('auto.components.right.sidebar.index.resize', 'Resize right sidebar')}
            onResizeStart={onResizeStart}
            onResetWidth={handleResetWidth}
          />
        )}
        <div
          className="flex flex-col flex-1 bg-sidebar overflow-hidden right-sidebar-column"
          style={{
            minWidth: isResizing ? RIGHT_SIDEBAR_MIN_WIDTH : renderedRightSidebarWidth,
            borderLeft: rightSidebarOpen ? '1px solid var(--sidebar-border)' : 'none'
          }}
        >
          {activityBarPosition === 'top' ? (
            <RightSidebarTopActivityBar
              hasDesktopWindowChrome={hasDesktopWindowChrome}
              topActivityStripRef={topActivityStripRef}
              topActivityLayout={topActivityLayout}
              effectiveTab={effectiveTab}
              onSelectTab={selectActivityTab}
              checksStatus={checksStatus}
              closeButton={closeButton}
              activityBarPosition={activityBarPosition}
              onChangeActivityBarPosition={setActivityBarPosition}
              arrangementItems={orderedItems}
              hiddenActiveItem={hiddenActiveItem}
              isBotPage={isBotPage}
            />
          ) : (
            /* The 40px activity bar absorbs part of the 138px window-control overlay; inset the header by the remaining 98px. */
            <div className="flex h-(--app-header-height) min-h-(--app-header-height) items-center justify-between border-b border-border px-3 right-sidebar-header-side-inset right-sidebar-header-drag">
              <span className="min-w-0 truncate text-[11px] font-semibold uppercase tracking-wider text-foreground">
                {orderedItems.find((item) => item.id === effectiveTab)?.title ?? ''}
              </span>
              <TooltipProvider>
                <div className="flex items-center">{closeButton}</div>
              </TooltipProvider>
            </div>
          )}

          {panelContent}
          {rightSidebarOpen ? footer : null}
        </div>

        {activityBarPosition === 'side' && (
          <ContextMenu>
            <ContextMenuTrigger
              asChild
              onContextMenu={contextPlugin.onContextMenu}
              onPointerDown={contextPlugin.onPointerDown}
            >
              <div className="flex flex-col items-center w-10 min-w-[40px] bg-sidebar border-l border-border side-activity-bar-windows-inset">
                <TooltipProvider>
                  <SortableContext
                    items={visibleItems.map((item) => item.id)}
                    strategy={verticalListSortingStrategy}
                  >
                    {sideActivityBarIcons}
                  </SortableContext>
                  {hiddenActiveItem && (
                    <TopActivityOverflowMenu
                      items={[hiddenActiveItem]}
                      activeTab={effectiveTab}
                      onSelect={selectActivityTab}
                      checksStatus={checksStatus}
                      arrangementItems={orderedItems}
                      activityBarPosition={activityBarPosition}
                      onChangeActivityBarPosition={setActivityBarPosition}
                      isBotPage={isBotPage}
                    />
                  )}
                </TooltipProvider>
              </div>
            </ContextMenuTrigger>
            <ActivityBarPositionMenu
              currentPosition={activityBarPosition}
              onChangePosition={setActivityBarPosition}
              pluginKey={contextPlugin.pluginKey}
              itemId={contextPlugin.itemId}
              items={orderedItems}
              isBotPage={isBotPage}
            />
          </ContextMenu>
        )}
      </div>
    </DndContext>
  )
}

const RightSidebar = React.memo(RightSidebarInner)
export default RightSidebar
