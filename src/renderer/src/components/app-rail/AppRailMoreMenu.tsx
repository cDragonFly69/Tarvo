import React, { useLayoutEffect, useRef, useState } from 'react'
import { RiEqualizer2Line, RiMoreFill, RiMoreLine } from '@remixicon/react'
import { useTranslate } from '@/i18n/use-translate'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { APP_RAIL_ICON_SIZE, AppRailButton } from './AppRailButton'
import { APP_RAIL_GAP_PX, APP_RAIL_SLOT_PX, appRailSlotCapacity } from './app-rail-overflow'
import {
  AppRailCustomizeRows,
  refocusTriggerIfFocusLost,
  useAppRailCustomizeLabel,
  useMenuHeldInPlace,
  type AppRailCustomizeRow
} from './AppRailCustomizeMenu'

/**
 * What doesn't fit on a short rail: folded pages, then Customize (the "…" this button replaced). The account button
 * never folds in here.
 */
export function AppRailMoreMenu({
  tabStop,
  destinations,
  customizeRows
}: {
  tabStop: boolean
  /** Folded destinations, in rail order: plain rows that open their page. */
  destinations: readonly {
    id: string
    label: string
    icon: React.ReactNode
    current: boolean
    /** The page moves focus itself when it opens (Automations' title), so the menu must not refocus its trigger. */
    ownsFocusOnOpen?: boolean
    onSelect: () => void
  }[]
  customizeRows: readonly AppRailCustomizeRow[]
}): React.JSX.Element {
  const t = useTranslate()
  // Why: Radix refocuses the trigger in a timeout after closing, which would land after (or before, on a cold page
  // load) the page's own focus; yielding makes the page's focus win every time.
  const yieldCloseFocusRef = useRef(false)
  const label = t('appRail.more', 'More')
  const triggerRef = useRef<HTMLButtonElement>(null)
  const customizeLabel = useAppRailCustomizeLabel()
  const customizeTriggerRef = useRef<HTMLDivElement>(null)
  const [customizeOpen, setCustomizeOpen] = useState(false)
  // Toggling a page on while folded adds a row above Customize; keep its submenu put.
  const customizeHeldInPlace = useMenuHeldInPlace(customizeOpen, customizeTriggerRef, customizeRows)
  const current = destinations.find((destination) => destination.current)?.label
  return (
    <DropdownMenu modal={false}>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <AppRailButton
              ref={triggerRef}
              itemId="more"
              label={current ? `${label}, ${current}` : label}
              active={current !== undefined}
              tabStop={tabStop}
              icon={
                current !== undefined ? (
                  <RiMoreFill size={APP_RAIL_ICON_SIZE} aria-hidden />
                ) : (
                  <RiMoreLine size={APP_RAIL_ICON_SIZE} aria-hidden />
                )
              }
            />
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent side="right" sideOffset={6}>
          {current ? `${label} · ${current}` : label}
        </TooltipContent>
      </Tooltip>
      <DropdownMenuContent
        density="comfortable"
        side="right"
        align="start"
        sideOffset={8}
        className="w-52"
        onCloseAutoFocus={(event) => {
          if (yieldCloseFocusRef.current) {
            yieldCloseFocusRef.current = false
            event.preventDefault()
          } else {
            refocusTriggerIfFocusLost(triggerRef.current)
          }
        }}
      >
        {destinations.map((destination) => (
          <DropdownMenuItem
            key={destination.id}
            onSelect={() => {
              yieldCloseFocusRef.current = destination.ownsFocusOnOpen === true
              destination.onSelect()
            }}
            aria-current={destination.current ? 'page' : undefined}
          >
            {destination.icon}
            {destination.label}
          </DropdownMenuItem>
        ))}
        {destinations.length > 0 ? <DropdownMenuSeparator /> : null}
        <DropdownMenuSub open={customizeOpen} onOpenChange={setCustomizeOpen}>
          <DropdownMenuSubTrigger ref={customizeTriggerRef}>
            <RiEqualizer2Line className="size-3.5" aria-hidden />
            {customizeLabel}
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent scrollable {...customizeHeldInPlace}>
            <AppRailCustomizeRows rows={customizeRows} />
          </DropdownMenuSubContent>
        </DropdownMenuSub>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/**
 * Whole slots that fit in the toolbar; state changes only when that number changes, not per pixel.
 * `onWillChange` runs just before a new count is committed, so callers can sample state tied to that transition.
 */
export function useAppRailSlotCapacity(
  toolbar: HTMLElement | null,
  onWillChange?: () => void
): number {
  const [capacity, setCapacity] = useState(Number.POSITIVE_INFINITY)
  const lastRef = useRef(Number.POSITIVE_INFINITY)
  const onWillChangeRef = useRef(onWillChange)
  useLayoutEffect(() => {
    onWillChangeRef.current = onWillChange
  })
  useLayoutEffect(() => {
    if (!toolbar) {
      return
    }
    let retired = false
    const measure = (): void => {
      if (retired) {
        return
      }
      // The toolbar has no border and is sized by the rail column (flex-1, min-h-0), never by its content.
      const style = getComputedStyle(toolbar)
      const padding =
        (Number.parseFloat(style.paddingTop) || 0) + (Number.parseFloat(style.paddingBottom) || 0)
      const button = toolbar.querySelector<HTMLElement>('[data-app-rail-item]')
      const slot = button
        ? button.getBoundingClientRect().height + APP_RAIL_GAP_PX
        : APP_RAIL_SLOT_PX
      const next = appRailSlotCapacity(toolbar.getBoundingClientRect().height - padding, slot)
      if (next === lastRef.current) {
        return
      }
      // The first measure isn't a transition: nothing was rendered under another partition yet.
      if (lastRef.current !== Number.POSITIVE_INFINITY) {
        onWillChangeRef.current?.()
      }
      lastRef.current = next
      setCapacity(next)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(toolbar)
    const button = toolbar.querySelector<HTMLElement>('[data-app-rail-item]')
    if (button) {
      observer.observe(button)
    }
    return () => {
      retired = true
      observer.disconnect()
    }
  }, [toolbar])
  return capacity
}
