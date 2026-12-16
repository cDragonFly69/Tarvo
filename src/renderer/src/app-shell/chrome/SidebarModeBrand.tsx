import { useAppStore } from '@/store'
import { SidebarModeSlider } from '@/components/code-mode/SidebarModeSlider'
import { SidebarBrandTitle } from './SidebarBrandTitle'

export function SidebarModeBrand(): React.JSX.Element {
  const showTitle = useAppStore((state) => state.settings?.showTitlebarAppName !== false)
  return (
    <div
      data-sidebar-mode-brand=""
      className="flex h-9 shrink-0 items-center gap-1.5"
      style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
    >
      {showTitle ? (
        <div className="w-16 shrink-0">
          <SidebarBrandTitle variant="sidebar" />
        </div>
      ) : null}
      <SidebarModeSlider />
    </div>
  )
}
