import React, { useCallback, useLayoutEffect, useRef, useState } from 'react'
import {
  RiCheckboxMultipleFill,
  RiCheckboxMultipleLine,
  RiFolder3Fill,
  RiFolder3Line,
  RiSmartphoneFill,
  RiSmartphoneLine,
  RiSparkling2Fill,
  RiSparkling2Line,
  RiStackFill,
  RiStackLine,
  RiTimerFlashFill,
  RiTimerFlashLine
} from '@remixicon/react'
import { useAppStore } from '@/store/index'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { useHelpMenuController } from '@/components/sidebar/chrome/help-menu-controller'
import { nextAppRailFocusIndex } from './app-rail-roving-focus'
import { APP_RAIL_WIDTH, WORKSPACE_LIST_REGION_ID } from './app-rail-layout'
import {
  activateWorkspacesRailItem,
  isWorkspacesRailItemActive,
  navigateFromRail
} from './app-rail-navigation'
import {
  APP_RAIL_ICON_SIZE,
  APP_RAIL_ITEM_ATTRIBUTE,
  AppRailButton,
  RailItem,
  isAppRailItemId,
  type AppRailItemId
} from './AppRailButton'
import { AppRailMoreMenu, useAppRailSlotCapacity } from './AppRailMoreMenu'
import { AppRailCustomizeMenu, type AppRailCustomizeRow } from './AppRailCustomizeMenu'
import { AppRailAccountMenu } from './AppRailAccountMenu'
import { AppRailUpdateCenterButton } from './AppRailUpdateCenterButton'
import { ProviderQuotaRingRail } from '@/components/status-bar/usage/ProviderQuotaRingRail'
import { partitionAppRail } from './app-rail-overflow'
import { railItemOwningFocus } from './app-rail-focus-ownership'
import { useWorkspaceListRegionPresent } from './workspace-list-region-presence'
import {
  APP_RAIL_DESTINATION_IDS,
  activateRailDestination,
  selectCurrentRailDestination,
  selectShownRailDestinationsKey,
  setRailDestinationShown,
  shownRailDestinationsFromKey,
  type AppRailDestinationId
} from './app-rail-destinations'
import { getTitlebarSidebarToggle } from '@/app-shell/chrome/titlebar-sidebar-toggle-ref'
import { useTavroToolDestinations } from '../tavro-tools/TavroToolsNavigation'

function destinationLabel(id: AppRailDestinationId, t: Translate): string {
  switch (id) {
    case 'tasks':
      return t('auto.components.sidebar.SidebarNav.fee535205b', 'Tasks')
    case 'automations':
      return t('auto.components.sidebar.SidebarNav.f323383e9a', 'Automations')
    case 'artifacts':
      return t('auto.components.sidebar.SidebarNav.artifacts', 'Artifacts')
    case 'skills':
      return t('auto.components.sidebar.SidebarNav.skills', 'Skills')
    case 'mobile':
      return t('auto.components.sidebar.SidebarNav.1b5c41caee', 'Tavro Mobile')
  }
}

function destinationIcon(
  id: AppRailDestinationId,
  size: number,
  active = false,
  className?: string
): React.ReactNode {
  const props = { size, className, 'aria-hidden': true }
  switch (id) {
    case 'tasks':
      return active ? <RiCheckboxMultipleFill {...props} /> : <RiCheckboxMultipleLine {...props} />
    case 'automations':
      return active ? <RiTimerFlashFill {...props} /> : <RiTimerFlashLine {...props} />
    case 'artifacts':
      return active ? <RiFolder3Fill {...props} /> : <RiFolder3Line {...props} />
    case 'skills':
      return active ? <RiSparkling2Fill {...props} /> : <RiSparkling2Line {...props} />
    case 'mobile':
      return active ? <RiSmartphoneFill {...props} /> : <RiSmartphoneLine {...props} />
  }
}

/** Icon-only app navigation below the left titlebar; one tab stop, arrow keys move within it. */
export function AppRail({
  listVisible,
  style
}: {
  listVisible: boolean
  style?: React.CSSProperties
}): React.JSX.Element {
  const t = useTranslate()
  const workspacesActive = useAppStore(isWorkspacesRailItemActive)
  const settingsActive = useAppStore((s) => s.activeView === 'settings')
  const shownDestinationsKey = useAppStore(selectShownRailDestinationsKey)
  const currentDestination = useAppStore(selectCurrentRailDestination)
  const toolDestinations = useTavroToolDestinations()
  const listShowsWorkspaces = useAppStore((s) => (s.sidebarBody ?? 'workspaces') === 'workspaces')
  const listRegionPresent = useWorkspaceListRegionPresent()
  const help = useHelpMenuController()

  const toolbarRef = useRef<HTMLDivElement | null>(null)
  const [toolbar, setToolbar] = useState<HTMLDivElement | null>(null)
  // Why stable: a new ref callback each render makes React detach (null) and reattach it, and those two setToolbar
  // calls schedule an extra rail render per update when the compiler is off (TAVRO_REACT_COMPILER=0).
  const attachToolbar = useCallback((node: HTMLDivElement | null) => {
    toolbarRef.current = node
    setToolbar(node)
  }, [])
  // Focus ownership sampled at the moment a fold/unfold is about to commit; only that transition may recover it.
  const transitionOwnerRef = useRef<AppRailItemId | null>(null)
  const capacity = useAppRailSlotCapacity(toolbar, () => {
    transitionOwnerRef.current = toolbarRef.current ? railItemOwningFocus(toolbarRef.current) : null
  })
  // Customize can change the shown set with its menu open; sample focus before that commits, as for a fold.
  useLayoutEffect(
    () =>
      useAppStore.subscribe((state, prev) => {
        if (
          state.settings !== prev.settings &&
          toolbarRef.current &&
          selectShownRailDestinationsKey(state) !== selectShownRailDestinationsKey(prev)
        ) {
          // A second change before the commit must not drop the owner the first one sampled.
          transitionOwnerRef.current =
            railItemOwningFocus(toolbarRef.current) ?? transitionOwnerRef.current
        }
      }),
    []
  )
  // Hidden destinations are left out before partitioning; hidden is never folded.
  const shownDestinationIds = shownRailDestinationsFromKey(shownDestinationsKey)
  const shownDestinations = [
    ...toolDestinations.map(({ Icon, ActiveIcon, ...destination }) => {
      const RailIcon = destination.current ? ActiveIcon : Icon
      return {
        ...destination,
        icon: <RailIcon size={APP_RAIL_ICON_SIZE} aria-hidden />,
        menuIcon: <RailIcon className="size-4" aria-hidden />,
        ownsFocusOnOpen: false
      }
    }),
    ...shownDestinationIds.map((id) => {
      const current = id === currentDestination
      return {
        id,
        label: destinationLabel(id, t),
        icon: destinationIcon(id, APP_RAIL_ICON_SIZE, current),
        menuIcon: destinationIcon(id, 16, current),
        current,
        ownsFocusOnOpen: id === 'automations',
        onSelect: () => activateRailDestination(id)
      }
    })
  ]
  const partition = partitionAppRail(shownDestinations.length, capacity)
  const railDestinations = shownDestinations.slice(0, partition.shownDestinations)
  const foldedDestinations = shownDestinations.slice(partition.shownDestinations)

  const renderedItems: AppRailItemId[] = [
    'workspaces',
    ...railDestinations.map((destination) => destination.id),
    partition.more ? 'more' : 'customize',
    'account'
  ]
  const shownCurrentDestination = shownDestinations.find((destination) => destination.current)
  const activeItem: AppRailItemId | null = workspacesActive
    ? 'workspaces'
    : shownCurrentDestination
      ? railDestinations.includes(shownCurrentDestination)
        ? shownCurrentDestination.id
        : 'more'
      : settingsActive
        ? 'account'
        : null
  const [lastFocusedItem, setLastFocusedItem] = useState<AppRailItemId | null>(null)
  const tabStopItem =
    lastFocusedItem && renderedItems.includes(lastFocusedItem)
      ? lastFocusedItem
      : activeItem && renderedItems.includes(activeItem)
        ? activeItem
        : renderedItems[0]

  const renderedKey = renderedItems.join(',')
  const renderedItemsRef = useRef(renderedItems)
  // An owner whose recovery frame has not run yet; a change that cancels the frame must hand it to the next one.
  const pendingRecoveryOwnerRef = useRef<AppRailItemId | null>(null)
  useLayoutEffect(() => {
    renderedItemsRef.current = renderedItems
  })
  // If the transition removed the focused button or its open menu, focus its new home: the button itself if it is
  // still rendered, else the "…" slot (More it folded into, or Customize/More swapping forms). Connected focus stays.
  useLayoutEffect(() => {
    const owner = transitionOwnerRef.current ?? pendingRecoveryOwnerRef.current
    transitionOwnerRef.current = null
    pendingRecoveryOwnerRef.current = owner
    if (!owner) {
      return
    }
    const frame = requestAnimationFrame(() => {
      pendingRecoveryOwnerRef.current = null
      const active = document.activeElement
      if (active && active !== document.body && active.isConnected) {
        return
      }
      const rendered = renderedItemsRef.current
      const home = rendered.includes(owner)
        ? owner
        : rendered.includes('more')
          ? 'more'
          : 'customize'
      toolbarRef.current
        ?.querySelector<HTMLElement>(`[${APP_RAIL_ITEM_ATTRIBUTE}="${home}"]`)
        ?.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(frame)
    // The shown set is a dep so a sample taken for a change that moved nothing on the rail is consumed, not kept.
  }, [renderedKey, shownDestinationsKey])

  // Turning the experiment off unmounts the rail (cleanup runs before its nodes leave the DOM): if a rail button or a
  // menu opened from one has focus, hand it to the titlebar's sidebar toggle, else blur. Other focus is untouched.
  useLayoutEffect(() => {
    const ownedToolbar = toolbarRef.current
    return () => {
      if (!ownedToolbar || railItemOwningFocus(ownedToolbar) === null) {
        return
      }
      const fallback = getTitlebarSidebarToggle()
      if (fallback) {
        fallback.focus({ preventScroll: true })
      } else {
        const active = document.activeElement
        if (active instanceof HTMLElement) {
          active.blur()
        }
      }
    }
  }, [])

  const navigationLabel = t('appRail.navigationLabel', 'App navigation')
  // The toolbar inside the landmark gets its own name so screen readers don't hear "App navigation" twice.
  const toolsLabel = t('appRail.toolsLabel', 'App tools')
  const workspacesLabel = t('appRail.workspaces', 'Workspaces')
  const shownDestinationSet = new Set<AppRailDestinationId>(shownDestinationIds)
  // Optional pages retain the visibility preferences shared with Settings.
  const customizeRows: AppRailCustomizeRow[] = APP_RAIL_DESTINATION_IDS.map((id) => ({
    id,
    label: destinationLabel(id, t),
    icon: destinationIcon(id, 14, false, 'size-3.5'),
    shown: shownDestinationSet.has(id),
    onToggle: () => setRailDestinationShown(id, !shownDestinationSet.has(id))
  }))
  const openSettings = (): void => useAppStore.getState().openSettingsPage()

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    const items = Array.from(
      toolbarRef.current?.querySelectorAll<HTMLElement>(`[${APP_RAIL_ITEM_ATTRIBUTE}]`) ?? []
    )
    // Capture phase + preventDefault keeps Radix menu triggers from opening on ArrowDown; menu content portals but still propagates here, so only rail buttons rove.
    const target = event.target
    const index = target instanceof HTMLElement ? items.indexOf(target) : -1
    if (index === -1) {
      return
    }
    // The account button is last, so ArrowDown opens its menu (Radix's trigger key) instead of wrapping to the top.
    if (
      event.key === 'ArrowDown' &&
      items[index].getAttribute(APP_RAIL_ITEM_ATTRIBUTE) === 'account'
    ) {
      return
    }
    const next = nextAppRailFocusIndex(event.key, index, items.length)
    if (next === null) {
      return
    }
    event.preventDefault()
    items[next].focus()
  }

  const handleFocus = (event: React.FocusEvent<HTMLDivElement>): void => {
    const itemId =
      event.target instanceof HTMLElement
        ? event.target.getAttribute(APP_RAIL_ITEM_ATTRIBUTE)
        : null
    if (isAppRailItemId(itemId)) {
      setLastFocusedItem(itemId)
    }
  }

  return (
    <nav
      aria-label={navigationLabel}
      className="flex min-h-0 flex-1 shrink-0 flex-col border-r border-worktree-sidebar-border bg-worktree-sidebar"
      style={{ width: APP_RAIL_WIDTH, ...style }}
    >
      {/* Why pb-1: the account button lines up with the list footer icons and its focus ring stays unclipped. */}
      <div
        ref={attachToolbar}
        role="toolbar"
        aria-orientation="vertical"
        aria-label={toolsLabel}
        className="flex min-h-0 flex-1 flex-col items-center justify-between overflow-hidden pt-2 pb-1"
        onKeyDownCapture={handleKeyDown}
        onFocus={handleFocus}
      >
        <div className="flex flex-col items-center gap-1.5">
          <RailItem tooltip={workspacesLabel}>
            <AppRailButton
              itemId="workspaces"
              icon={
                workspacesActive ? (
                  <RiStackFill size={APP_RAIL_ICON_SIZE} aria-hidden />
                ) : (
                  <RiStackLine size={APP_RAIL_ICON_SIZE} aria-hidden />
                )
              }
              label={workspacesLabel}
              active={workspacesActive}
              // Expansion describes only the content actually in the list column.
              aria-expanded={listShowsWorkspaces ? listVisible : undefined}
              aria-controls={
                listShowsWorkspaces && listRegionPresent ? WORKSPACE_LIST_REGION_ID : undefined
              }
              tabStop={tabStopItem === 'workspaces'}
              onClick={() => navigateFromRail(() => activateWorkspacesRailItem(useAppStore))}
            />
          </RailItem>
          {railDestinations.map((destination) => (
            <RailItem key={destination.id} tooltip={destination.label}>
              <AppRailButton
                itemId={destination.id}
                icon={destination.icon}
                label={destination.label}
                active={destination.current}
                tabStop={tabStopItem === destination.id}
                onClick={destination.onSelect}
              />
            </RailItem>
          ))}
          {partition.more ? (
            <AppRailMoreMenu
              tabStop={tabStopItem === 'more'}
              customizeRows={customizeRows}
              destinations={foldedDestinations.map((destination) => ({
                ...destination,
                icon: destination.menuIcon
              }))}
            />
          ) : (
            <AppRailCustomizeMenu rows={customizeRows} tabStop={tabStopItem === 'customize'} />
          )}
        </div>
        <div className="flex flex-col items-center gap-1.5">
          <AppRailUpdateCenterButton />
          <ProviderQuotaRingRail orientation="vertical" />
          <AppRailAccountMenu
            help={help}
            settingsActive={settingsActive}
            onOpenSettings={openSettings}
            tabStop={tabStopItem === 'account'}
          />
        </div>
      </div>
    </nav>
  )
}
