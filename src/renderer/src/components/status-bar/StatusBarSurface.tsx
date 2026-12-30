import React from 'react'
import { useTranslation } from 'react-i18next'
import { lazyWithRetry } from '@/app-shell/startup/lazy-with-retry'
import { shouldOpenStatusBarContextMenu } from './composition/status-bar-context-menu-policy'
import { SkillUpdateStatusSegment } from './updates/SkillUpdateStatusSegment'
import { NativeChatResumeStatusSegment } from './NativeChatResumeStatusSegment'
import { CaffeinateStatusSegment } from './CaffeinateStatusSegment'
import { PluginStatusBarItems } from './plugins/PluginStatusBarItems'
import { RemoteServerUpdateStatusSegment } from './updates/RemoteServerUpdateStatusSegment'
import { CLOSE_ALL_CONTEXT_MENUS_EVENT } from '@/lib/overlay-interaction/close-all-context-menus'
import { useStatusBarController } from './composition/use-status-bar-controller'
import { scrollStripSidewaysOnWheel } from '../tab-bar/strip/tab-strip-scroll-metrics'
import { StatusBarVisibilityMenu } from './composition/StatusBarVisibilityMenu'
import { isPairedWebClientWindow } from '@/app-shell/chrome/desktop-window-chrome'
import { cn } from '@/lib/class-names'
import { GitBlameStatusSegment } from './GitBlameStatusSegment'
import { ClockStatusSegment } from './clock/ClockStatusSegment'
import { useCompactTopBar } from '../tab-bar/workspace-bar/use-compact-top-bar'

const PetStatusSegment = lazyWithRetry(() =>
  import('./PetStatusSegment').then((module) => ({ default: module.PetStatusSegment }))
)
const ResourceUsageStatusSegment = lazyWithRetry(() =>
  import('./resources/ResourceUsageStatusSegment').then((module) => ({
    default: module.ResourceUsageStatusSegment
  }))
)
const PortsStatusSegment = lazyWithRetry(() =>
  import('./host-connections/PortsStatusSegment').then((module) => ({
    default: module.PortsStatusSegment
  }))
)
const SshStatusSegment = lazyWithRetry(() =>
  import('./host-connections/SshStatusSegment').then((module) => ({
    default: module.SshStatusSegment
  }))
)

/** Vertical wheel scrolls the segments sideways, as the tab strip does; React's onWheel is passive. */
function attachSidewaysWheel(el: HTMLDivElement | null): (() => void) | undefined {
  if (!el) {
    return undefined
  }
  const onWheel = (event: WheelEvent): void => {
    scrollStripSidewaysOnWheel(el, event)
  }
  el.addEventListener('wheel', onWheel, { passive: false })
  return () => el.removeEventListener('wheel', onWheel)
}

export type StatusBarProps = {
  floatingTerminalOpen: boolean
  placement?: 'top' | 'bottom'
  /** Compact floating pill at bottom-right when the right sidebar is closed. */
  floating?: boolean
}

export function StatusBarSurface({
  floatingTerminalOpen,
  placement = 'bottom',
  floating = false
}: StatusBarProps): React.JSX.Element | null {
  // Memoized labels still need to follow language changes.
  useTranslation()
  const controller = useStatusBarController(floatingTerminalOpen)
  if (!controller) {
    return null
  }
  return (
    <StatusBarSurfaceContent placement={placement} floating={floating} controller={controller} />
  )
}

function StatusBarSurfaceContent({
  placement = 'bottom',
  floating = false,
  controller
}: Pick<StatusBarProps, 'placement' | 'floating'> & {
  controller: NonNullable<ReturnType<typeof useStatusBarController>>
}): React.JSX.Element {
  const {
    petEnabled,
    setMenuOpen,
    setMenuPoint,
    showGitBlame,
    showPorts,
    showResourceUsage,
    showSsh
  } = controller
  const isTop = placement === 'top'
  const docked = !isTop && !floating
  // The compact top bar carries the clock, and idle controls stay out of its panel's footer.
  const compact = useCompactTopBar() && docked
  const desktop = !isPairedWebClientWindow()
  const awake = desktop ? <CaffeinateStatusSegment onlyWhileActive={compact} /> : null
  const hostControls = (
    <React.Suspense fallback={null}>
      {showResourceUsage ? <ResourceUsageStatusSegment /> : null}
      {showPorts ? <PortsStatusSegment onlyWithPorts={compact} /> : null}
      {showSsh ? <SshStatusSegment onlyWhileActive={compact} /> : null}
    </React.Suspense>
  )
  return (
    <div
      data-tavro-status-bar=""
      data-status-bar-placement={placement}
      data-status-bar-floating={floating ? '' : undefined}
      // Clip without letting focus scroll the whole bar. Spare focus rings and badge dots.
      className={
        isTop
          ? '@container flex items-center min-h-8 pointer-coarse:min-h-10 pl-3 pr-[calc(0.75rem+var(--window-controls-width,0px))] gap-3 overflow-clip [overflow-clip-margin:3px] whitespace-nowrap border-b border-border bg-[var(--bg-titlebar,var(--worktree-sidebar))] text-[12px] select-none shrink-0 relative'
          : floating
            ? '@container flex items-center h-8 px-2.5 gap-3 overflow-clip [overflow-clip-margin:3px] whitespace-nowrap rounded-lg border border-border/80 bg-popover/90 backdrop-blur-sm shadow-sm text-[12px] select-none shrink-0'
            : 'workspace-bottom-row @container mb-1 flex items-center justify-start pl-3 pr-14 gap-x-1.5 overflow-clip [overflow-clip-margin:3px] whitespace-nowrap bg-transparent text-[11.5px] text-muted-foreground/80 select-none shrink-0 relative'
      }
      style={isTop ? ({ WebkitAppRegion: 'drag' } as React.CSSProperties) : undefined}
      onContextMenuCapture={(event) => {
        if (!shouldOpenStatusBarContextMenu(event.target)) {
          return
        }
        // Close peer menus and anchor at the cursor so repeated right-clicks reposition the menu.
        event.preventDefault()
        window.dispatchEvent(new Event(CLOSE_ALL_CONTEXT_MENUS_EVENT))
        const bounds = event.currentTarget.getBoundingClientRect()
        setMenuPoint({ x: event.clientX - bounds.left, y: event.clientY - bounds.top })
        setMenuOpen(true)
      }}
    >
      {docked && (
        <div
          data-status-bar-controls=""
          className="flex shrink-0 max-w-[calc(100%-12ch)] overflow-x-auto scrollbar-none items-center justify-start gap-x-1.5 @max-[380px]:gap-0 empty:hidden [&>*]:shrink-0"
        >
          {awake}
          {hostControls}
        </div>
      )}
      <div
        ref={attachSidewaysWheel}
        className={cn(
          '-mx-1 flex min-w-0 items-center self-stretch overflow-x-auto scrollbar-none',
          docked ? 'has-[>div:empty]:hidden' : 'ml-auto'
        )}
        style={isTop ? ({ WebkitAppRegion: 'no-drag' } as React.CSSProperties) : undefined}
      >
        <div className="flex w-max shrink-0 items-center gap-1.5 px-1">
          {desktop ? <PluginStatusBarItems /> : null}
          {!docked && awake}
          <RemoteServerUpdateStatusSegment />
          <SkillUpdateStatusSegment />
          <NativeChatResumeStatusSegment />
          {showGitBlame ? <GitBlameStatusSegment /> : null}
          <React.Suspense fallback={null}>
            {petEnabled ? <PetStatusSegment /> : null}
          </React.Suspense>
          {!docked && hostControls}
        </div>
      </div>
      <div
        className={cn(
          '@container/clock flex min-w-[10ch] flex-1 justify-end font-mono',
          docked ? '@max-[380px]:text-[10.5px]' : 'max-w-[31ch]'
        )}
        style={isTop ? ({ WebkitAppRegion: 'no-drag' } as React.CSSProperties) : undefined}
      >
        {compact ? null : <ClockStatusSegment />}
      </div>

      <StatusBarVisibilityMenu controller={controller} />
    </div>
  )
}
