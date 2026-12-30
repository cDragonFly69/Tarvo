import { useAppStore } from '@/store'
import { SidebarBrandTitle } from './SidebarBrandTitle'
import { TavroNavBrandButton } from './TavroNavBrandButton'

export function SidebarModeBrand(): React.JSX.Element {
  const showTitle = useAppStore((state) => state.settings?.showTitlebarAppName !== false)
  return (
    <div
      data-sidebar-mode-brand=""
      className="flex h-9 shrink-0 items-center gap-1"
      style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
    >
      <TavroNavBrandButton />
      {showTitle ? (
        <div className="min-w-0 shrink-0">
          <SidebarBrandTitle variant="sidebar" />
        </div>
      ) : null}
    </div>
  )
}
