import { useCodeNavigation } from '@/components/code-mode/code-navigation'
import { SidebarModeSlider } from '@/components/code-mode/SidebarModeSlider'
import { useCallback, useRef } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { SidebarToggleIcon } from '@/components/icons/SidebarToggleIcon'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { Button } from '@/components/ui/button'
import { keepPaneFocusPressProps } from '@/lib/overlay-interaction/focus-keeping-press'
import { useTranslate } from '@/i18n/use-translate'
import { useShortcutLabel } from '../../lib/keyboard/useShortcutLabel'
import { useAppStore } from '../../store/index'
import {
  canGoBackWorktreeHistory,
  canGoForwardWorktreeHistory
} from '@/store/slices/ui/workspace-navigation-history'
import { showWorkspaceListThen } from '../../components/app-rail/app-rail-navigation'
import { useCodeMode } from '@/components/code-mode/code-project-session'
import { requestCodeProjectSidebarToggle } from '@/components/code-mode/code-project-sidebar-toggle'
import {
  registerTitlebarSidebarToggle,
  unregisterTitlebarSidebarToggle
} from './titlebar-sidebar-toggle-ref'
import {
  WINDOWS_CAPTION_CONTROLS_WIDTH,
  WINDOWS_TITLEBAR_HEIGHT
} from '../../../../shared/app-lifecycle/windows/windows-titlebar-metrics'

export const WINDOWS_TITLEBAR_MENU_SECTIONS = [
  { id: 'file', labelKey: 'menu.file', defaultLabel: 'File' },
  { id: 'edit', labelKey: 'menu.edit', defaultLabel: 'Edit' },
  { id: 'view', labelKey: 'menu.view', defaultLabel: 'View' },
  { id: 'help', labelKey: 'menu.help', defaultLabel: 'Help' }
] as const

const CAPTION_RESERVE_WIDTH = `max(${WINDOWS_CAPTION_CONTROLS_WIDTH}px, calc(100vw - env(titlebar-area-width, calc(100vw - ${WINDOWS_CAPTION_CONTROLS_WIDTH}px))))`

/** Windows-only 34px native titlebar: navigation/menu on the left, drag center, system captions right. */
export function WindowsTitleBar(): React.JSX.Element {
  const t = useTranslate()
  const toggleSidebar = useAppStore((s) => s.toggleSidebar)
  const codeNavigation = useCodeNavigation()
  const canGoBack = useAppStore(canGoBackWorktreeHistory)
  const canGoForward = useAppStore(canGoForwardWorktreeHistory)
  const sidebarShortcutLabel = useShortcutLabel('sidebar.left.toggle')
  const backShortcutLabel = useShortcutLabel('worktree.history.back')
  const forwardShortcutLabel = useShortcutLabel('worktree.history.forward')
  const registeredToggleRef = useRef<HTMLButtonElement | null>(null)
  const sidebarToggleRef = useCallback((node: HTMLButtonElement | null) => {
    if (node) {
      registeredToggleRef.current = node
      registerTitlebarSidebarToggle(node)
    } else if (registeredToggleRef.current) {
      unregisterTitlebarSidebarToggle(registeredToggleRef.current)
      registeredToggleRef.current = null
    }
  }, [])

  const handleToggleSidebar = (): void => {
    if (useCodeMode.getState().visible) {
      requestCodeProjectSidebarToggle()
      return
    }
    if (!showWorkspaceListThen(useAppStore)) {
      toggleSidebar()
    }
  }

  return (
    <div
      data-windows-titlebar=""
      data-windows-titlebar-height={WINDOWS_TITLEBAR_HEIGHT}
      role="banner"
      className="windows-titlebar"
      style={{ height: `${WINDOWS_TITLEBAR_HEIGHT}px` }}
    >
      <div data-windows-titlebar-left="" className="windows-titlebar-left">
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              ref={sidebarToggleRef}
              type="button"
              variant="titlebar"
              size="icon-xs"
              className="[--icon-control-target:1.5rem] size-6"
              onClick={handleToggleSidebar}
              {...keepPaneFocusPressProps}
              aria-label={t('auto.App.e4b9e7dff7', 'Toggle sidebar')}
            >
              <SidebarToggleIcon side="left" size={16} />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom" sideOffset={6}>
            {t('auto.App.ce37cf5279', 'Toggle sidebar ({{value0}})', {
              value0: sidebarShortcutLabel
            })}
          </TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="titlebar-navigation"
              size="icon-xs"
              className="[--icon-control-target:1.5rem] size-6"
              onClick={() =>
                codeNavigation
                  ? codeNavigation.navigate('back')
                  : useAppStore.getState().goBackWorktree()
              }
              disabled={!(codeNavigation?.canGoBack ?? canGoBack)}
              aria-label={t('auto.App.064bd07810', 'Go back')}
            >
              <ChevronLeft size={16} strokeWidth={1.5} aria-hidden />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom" sideOffset={6}>
            {t('auto.App.fe21e8f6f5', 'Go back ({{value0}})', { value0: backShortcutLabel })}
          </TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="titlebar-navigation"
              size="icon-xs"
              className="[--icon-control-target:1.5rem] size-6"
              onClick={() =>
                codeNavigation
                  ? codeNavigation.navigate('forward')
                  : useAppStore.getState().goForwardWorktree()
              }
              disabled={!(codeNavigation?.canGoForward ?? canGoForward)}
              aria-label={t('auto.App.cf9099fe98', 'Go forward')}
            >
              <ChevronRight size={16} strokeWidth={1.5} aria-hidden />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom" sideOffset={6}>
            {t('auto.App.f7aa73e785', 'Go forward ({{value0}})', {
              value0: forwardShortcutLabel
            })}
          </TooltipContent>
        </Tooltip>
        <SidebarModeSlider />
        <span aria-hidden className="windows-titlebar-sep" />
        {WINDOWS_TITLEBAR_MENU_SECTIONS.map((section) => (
          <button
            key={section.id}
            type="button"
            data-windows-menu-section={section.id}
            className="windows-titlebar-btn"
            onClick={() => window.api.ui.popupMenu(section.id)}
          >
            {t(section.labelKey, section.defaultLabel)}
          </button>
        ))}
      </div>
      {/* Native drag region also handles double-click maximize/restore on Windows. */}
      <div
        data-windows-titlebar-drag=""
        className="windows-titlebar-drag"
        style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
      />
      <div
        data-windows-titlebar-captions=""
        data-windows-caption-reserve={CAPTION_RESERVE_WIDTH}
        aria-hidden="true"
        className="windows-titlebar-captions"
      />
    </div>
  )
}
