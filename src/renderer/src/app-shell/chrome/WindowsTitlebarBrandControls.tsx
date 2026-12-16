import { Search } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { SidebarModeSlider } from '@/components/code-mode/SidebarModeSlider'
import { SidebarBrandTitle } from './SidebarBrandTitle'
import { useAppStore } from '../../store/index'
import type { TitlebarLeftControlsLayout } from './TitlebarLeftControls'

/** Windows action-bar brand row: brand + mode slider on the left, optional search on the right. */
export function WindowsTitlebarBrandControls({
  layout,
  codeSidebar
}: {
  layout: Pick<TitlebarLeftControlsLayout, 'showTitlebarAppName' | 'leftTitlebarChromeLayout'>
  codeSidebar?: { onToggle: () => void; disabled: boolean }
}): React.JSX.Element {
  const t = useTranslate()
  const openModal = useAppStore((s) => s.openModal)
  const showSearch = !codeSidebar && !layout.leftTitlebarChromeLayout.isFloating
  return (
    <div
      data-windows-brand-bar=""
      className="flex h-full w-full min-w-0 items-center justify-between gap-2"
    >
      <div className="flex min-w-0 items-center gap-[9px]">
        {layout.showTitlebarAppName ? <SidebarBrandTitle variant="sidebar" /> : null}
        <SidebarModeSlider />
      </div>
      {showSearch ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              data-windows-brand-search=""
              className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors [-webkit-app-region:no-drag] hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label={t('auto.components.sidebar.SidebarNav.80611a8b10', 'Search')}
              onClick={() => openModal('worktree-palette')}
            >
              <Search className="size-4" strokeWidth={1.75} aria-hidden="true" />
            </button>
          </TooltipTrigger>
          <TooltipContent side="bottom" sideOffset={6}>
            {t('auto.components.sidebar.SidebarNav.80611a8b10', 'Search')}
          </TooltipContent>
        </Tooltip>
      ) : null}
    </div>
  )
}
