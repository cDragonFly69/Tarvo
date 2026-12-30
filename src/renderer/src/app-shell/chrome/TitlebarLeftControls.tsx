import { useCodeNavigation } from '@/components/code-mode/code-navigation'
import { SidebarModeSlider } from '@/components/code-mode/SidebarModeSlider'
import { useCompactTopBar } from '@/components/tab-bar/workspace-bar/use-compact-top-bar'
import { useCallback, useLayoutEffect, useRef } from 'react'
import { ChevronLeft, ChevronRight, MoreHorizontal } from 'lucide-react'
import { SidebarToggleIcon } from '@/components/icons/SidebarToggleIcon'
import { WindowsTitlebarBrandControls } from './WindowsTitlebarBrandControls'
import tavroBrandIcon from '@/assets/tavro-brand-icon.png'
import { useTranslate } from '@/i18n/use-translate'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { Button } from '@/components/ui/button'
import { keepPaneFocusPressProps } from '@/lib/overlay-interaction/focus-keeping-press'
import { shouldShowWorktreeHistoryControls } from './titlebar-worktree-history-controls'
import {
  canGoBackWorktreeHistory,
  canGoForwardWorktreeHistory
} from '@/store/slices/ui/workspace-navigation-history'
import { useShortcutLabel } from '../../lib/keyboard/useShortcutLabel'
import { useAppStore } from '../../store/index'
import { showWorkspaceListThen } from '../../components/app-rail/app-rail-navigation'
import { selectAppRailVisible } from '../../components/app-rail/app-rail-layout'
import {
  hasCustomTitleBar,
  hasMacTrafficLights,
  hasWindowsNativeTitleBar
} from './app-window-chrome'
import type { AppChromeLayout } from './use-app-chrome-layout'
import {
  registerTitlebarSidebarToggle,
  unregisterTitlebarSidebarToggle
} from './titlebar-sidebar-toggle-ref'

type TitlebarControlRole = 'menu' | 'toggle' | 'back' | 'forward'
type TitlebarControls = Record<TitlebarControlRole, HTMLButtonElement | null>
const TITLEBAR_CONTROL_ROLES: readonly TitlebarControlRole[] = ['menu', 'toggle', 'back', 'forward']

export type TitlebarLeftControlsLayout = Pick<
  AppChromeLayout,
  | 'activeView'
  | 'isFullScreen'
  | 'leftTitlebarChromeLayout'
  | 'showSidebar'
  | 'showTitlebarAppName'
  | 'titlebarLeftControlsRef'
>

// Every mounted instance's buttons. The column header and the page titlebar row can briefly both hold one during a view
// switch, and the old one can unmount after the new one mounted, so focus is restored against whichever is live.
const liveTitlebarControls = new Set<TitlebarControls>()

function isFocusableControl(control: HTMLButtonElement | null): control is HTMLButtonElement {
  return control !== null && control.isConnected && !control.disabled
}

function restoreTitlebarFocus(role: TitlebarControlRole): void {
  const active = document.activeElement
  // Anything focused since the control left (the user, a page, a dialog) wins.
  if (active !== null && active !== document.body) {
    return
  }
  for (const pick of [role, 'toggle'] as const) {
    for (const controls of liveTitlebarControls) {
      const control = controls[pick]
      if (isFocusableControl(control)) {
        control.focus({ preventScroll: true })
        return
      }
    }
  }
}

/**
 * With the rail on, these controls move between the column header and the page titlebar row as views switch, which
 * remounts them. Keep a keyboard user's focus on the same control (or the toggle, when that control is missing or
 * disabled in the new view, e.g. Forward at the end of history) instead of dropping it to the body.
 */
function useTitlebarControlFocusHandoff(controlsRef: React.RefObject<TitlebarControls>): void {
  useLayoutEffect(() => {
    // One object per instance; the buttons' refs fill it in before this runs and are cleared only after cleanup.
    const controls = controlsRef.current
    liveTitlebarControls.add(controls)
    return () => {
      liveTitlebarControls.delete(controls)
      if (!selectAppRailVisible(useAppStore.getState())) {
        return
      }
      // Why: a removed subtree's layout cleanups run before its nodes leave the DOM, so focus is still readable.
      const active = document.activeElement
      const role = TITLEBAR_CONTROL_ROLES.find(
        (candidate) => controls[candidate] !== null && controls[candidate] === active
      )
      if (role) {
        // After this commit (and any follow-up commit that mounts the moved controls) has painted.
        requestAnimationFrame(() => restoreTitlebarFocus(role))
      }
    }
  }, [controlsRef])
}

/** Reuse left chrome across full-width and sidebar-width headers so controls/popovers stay consistent. */
export function TitlebarLeftControls({
  layout,
  codeSidebar
}: {
  layout: TitlebarLeftControlsLayout
  codeSidebar?: { onToggle: () => void; disabled: boolean }
}): React.JSX.Element {
  const t = useTranslate()
  const toggleSidebar = useAppStore((s) => s.toggleSidebar)
  const codeNavigation = useCodeNavigation()
  const canGoBackWorktree = useAppStore(canGoBackWorktreeHistory)
  const canGoForwardWorktree = useAppStore(canGoForwardWorktreeHistory)
  const leftSidebarShortcutLabel = useShortcutLabel('sidebar.left.toggle')
  const historyBackShortcutLabel = useShortcutLabel('worktree.history.back')
  const historyForwardShortcutLabel = useShortcutLabel('worktree.history.forward')
  // Owned reference for focus fallbacks (the app rail), instead of a shared CSS-class query.
  const registeredToggleRef = useRef<HTMLButtonElement | null>(null)
  const controlsRef = useRef<TitlebarControls>({
    menu: null,
    toggle: null,
    back: null,
    forward: null
  })
  const menuButtonRef = useCallback((node: HTMLButtonElement | null) => {
    controlsRef.current.menu = node
  }, [])
  const backButtonRef = useCallback((node: HTMLButtonElement | null) => {
    controlsRef.current.back = node
  }, [])
  const forwardButtonRef = useCallback((node: HTMLButtonElement | null) => {
    controlsRef.current.forward = node
  }, [])
  const sidebarToggleRef = useCallback((node: HTMLButtonElement | null) => {
    controlsRef.current.toggle = node
    if (node) {
      registeredToggleRef.current = node
      registerTitlebarSidebarToggle(node)
    } else if (registeredToggleRef.current) {
      unregisterTitlebarSidebarToggle(registeredToggleRef.current)
      registeredToggleRef.current = null
    }
  }, [])
  useTitlebarControlFocusHandoff(controlsRef)
  const compactTopBar = useCompactTopBar()
  // The compact bar keeps their shortcuts and drops the buttons; code navigation still needs them.
  const showHistoryControls =
    !!codeSidebar || (!compactTopBar && shouldShowWorktreeHistoryControls(layout.activeView))

  // Windows moves navigation, menu and window controls into the dedicated 34px titlebar row.
  if (hasWindowsNativeTitleBar) {
    return (
      <div
        ref={codeSidebar ? undefined : layout.titlebarLeftControlsRef}
        data-titlebar-left-controls=""
        data-windows-titlebar-brand-slot=""
        className={`flex h-full shrink-0 items-center${
          codeSidebar || layout.leftTitlebarChromeLayout.isFloating
            ? ' w-max min-w-max'
            : ' w-full min-w-0 overflow-hidden'
        }`}
      >
        <WindowsTitlebarBrandControls layout={layout} codeSidebar={codeSidebar} />
      </div>
    )
  }

  return (
    // Measure the controls at their usable width, including any overhang beyond the sidebar.
    <div
      ref={codeSidebar ? undefined : layout.titlebarLeftControlsRef}
      data-titlebar-left-controls=""
      className={`flex h-full shrink-0 items-center${
        codeSidebar || layout.leftTitlebarChromeLayout.isFloating
          ? ' w-max min-w-max'
          : ' w-full min-w-max'
      }`}
    >
      <div className="flex h-full shrink-0 items-center">
        {hasMacTrafficLights && !layout.isFullScreen ? (
          <div className="titlebar-traffic-light-pad" />
        ) : hasCustomTitleBar ? (
          /* Replace native Windows/Linux chrome with logo and application-menu access. */
          <>
            <img src={tavroBrandIcon} alt="" aria-hidden className="titlebar-logo" />
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="titlebar"
                  size="icon-sm"
                  className="mr-2"
                  ref={menuButtonRef}
                  aria-label={t('auto.App.8b0b8eb54f', 'Application menu')}
                  onClick={() => window.api.ui.popupMenu()}
                  {...keepPaneFocusPressProps}
                >
                  <MoreHorizontal size={16} aria-hidden />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom" sideOffset={6}>
                {t('auto.App.8b0b8eb54f', 'Application menu')}
              </TooltipContent>
            </Tooltip>
          </>
        ) : (
          <div className="pl-2" />
        )}
        {layout.showSidebar && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="titlebar"
                size="icon-sm"
                className="titlebar-compact-toggle"
                ref={codeSidebar ? undefined : sidebarToggleRef}
                disabled={codeSidebar?.disabled}
                onClick={() => {
                  if (codeSidebar) {
                    codeSidebar.onToggle()
                    return
                  }
                  if (!showWorkspaceListThen(useAppStore)) {
                    toggleSidebar()
                  }
                }}
                {...keepPaneFocusPressProps}
                aria-label={t('auto.App.e4b9e7dff7', 'Toggle sidebar')}
              >
                <SidebarToggleIcon side="left" size={16} />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom" sideOffset={6}>
              {t('auto.App.ce37cf5279', 'Toggle sidebar ({{value0}})', {
                value0: leftSidebarShortcutLabel
              })}
            </TooltipContent>
          </Tooltip>
        )}
      </div>
      {/* Show shared workspace/page history wherever its shortcut is available. */}
      {showHistoryControls && (
        <div className="flex shrink-0 items-center">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="titlebar-navigation"
                size="icon-xs"
                className="titlebar-compact-icon"
                onClick={() =>
                  codeNavigation
                    ? codeNavigation.navigate('back')
                    : useAppStore.getState().goBackWorktree()
                }
                disabled={!(codeNavigation?.canGoBack ?? canGoBackWorktree)}
                ref={backButtonRef}
                aria-label={t('auto.App.064bd07810', 'Go back')}
              >
                <ChevronLeft size={16} strokeWidth={1.5} aria-hidden />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom" sideOffset={6}>
              {t('auto.App.fe21e8f6f5', 'Go back ({{value0}})', {
                value0: historyBackShortcutLabel
              })}
            </TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="titlebar-navigation"
                size="icon-xs"
                className="titlebar-compact-icon"
                onClick={() =>
                  codeNavigation
                    ? codeNavigation.navigate('forward')
                    : useAppStore.getState().goForwardWorktree()
                }
                disabled={!(codeNavigation?.canGoForward ?? canGoForwardWorktree)}
                ref={forwardButtonRef}
                aria-label={t('auto.App.cf9099fe98', 'Go forward')}
              >
                <ChevronRight size={16} strokeWidth={1.5} aria-hidden />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom" sideOffset={6}>
              {t('auto.App.f7aa73e785', 'Go forward ({{value0}})', {
                value0: historyForwardShortcutLabel
              })}
            </TooltipContent>
          </Tooltip>
        </div>
      )}
      <SidebarModeSlider />
    </div>
  )
}
