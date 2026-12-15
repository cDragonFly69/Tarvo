import productIdentity from '../../../../shared/product/product-identity.json'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger
} from '@/components/ui/context-menu'
import { useCodeMode } from '@/components/code-mode/code-project-session'
import { useAppStore } from '../../store/index'

/** Titlebar brand: follows the mode slider between Tavro conversation mode and TCode code mode. */
export function SidebarBrandTitle({
  variant = 'titlebar'
}: {
  variant?: 'titlebar' | 'sidebar'
} = {}): React.JSX.Element {
  const t = useTranslate()
  const codeMode = useCodeMode((state) => state.visible)
  const updateSettings = useAppStore((s) => s.updateSettings)
  const title = codeMode ? 'TCode' : productIdentity.name
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div
          className={cn('titlebar-app-name', variant === 'sidebar' && 'titlebar-app-name-brand')}
          data-sidebar-brand-title={variant === 'sidebar' ? '' : undefined}
          aria-label={title}
        >
          <span className="titlebar-app-name-main">{title}</span>
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent>
        <ContextMenuItem
          onSelect={() => {
            void updateSettings({ showTitlebarAppName: false })
          }}
        >
          {t('auto.App.e81217c1b7', 'Hide App Name')}
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  )
}
