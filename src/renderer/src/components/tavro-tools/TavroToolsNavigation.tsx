import {
  RiBarChartBoxFill,
  RiBarChartBoxLine,
  RiBookOpenFill,
  RiBookOpenLine,
  RiImageAiFill,
  RiImageAiLine,
  RiRobot2Fill,
  RiRobot2Line
} from '@remixicon/react'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { navigateFromRail } from '@/components/app-rail/app-rail-navigation'
import { openT3UsageModal } from '@/components/stats/t3-code/T3UsageModal'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store/index'

export function useTavroToolDestinations() {
  const t = useTranslate()
  const activeView = useAppStore((state) => state.activeView)
  const api = window.api?.tavroTools
  // A missing web namespace is a callable fallback proxy, not a desktop capability.
  if (isWebClientLocation() || !api || typeof api !== 'object') {
    return []
  }
  const pages = [
    {
      id: 'knowledge' as const,
      label: t('tavroTools.knowledge', 'Knowledge'),
      Icon: RiBookOpenLine,
      ActiveIcon: RiBookOpenFill
    },
    {
      id: 'image-studio' as const,
      label: t('tavroTools.imageStudio', 'Image studio'),
      Icon: RiImageAiLine,
      ActiveIcon: RiImageAiFill
    }
  ].map((destination) => ({
    ...destination,
    current: activeView === destination.id,
    onSelect: () =>
      navigateFromRail(() => {
        if (useAppStore.getState().activeView === 'settings') {
          useAppStore.getState().closeSettingsPage()
        }
        useAppStore.getState().setActiveView(destination.id)
      })
  }))
  return [
    ...pages,
    {
      id: 'usage' as const,
      label: t('auto.components.status.bar.UsageRosterPanel.title', 'Usage'),
      Icon: RiBarChartBoxLine,
      ActiveIcon: RiBarChartBoxFill,
      current: false,
      onSelect: () => openT3UsageModal('cost')
    },
    {
      id: 'accounts' as const,
      label: t('t3Providers.navTitle', 'Agent providers'),
      Icon: RiRobot2Line,
      ActiveIcon: RiRobot2Fill,
      // Settings owns the current-page state for this shortcut.
      current: false,
      onSelect: () =>
        navigateFromRail(() => {
          const state = useAppStore.getState()
          state.openSettingsTarget({ pane: 'accounts', repoId: null, hostScope: { kind: 'local' } })
          state.openSettingsPage()
        })
    }
  ]
}

export function TavroToolsSidebarEntry(): React.JSX.Element | null {
  const destinations = useTavroToolDestinations()
  if (!destinations.length) {
    return null
  }
  return (
    <>
      {destinations.map(({ id, label, Icon, ActiveIcon, current, onSelect }) => {
        const RenderedIcon = current ? ActiveIcon : Icon
        return (
          <Button
            key={id}
            type="button"
            variant="ghost-inset"
            size="sm"
            className="min-h-11 w-full justify-start gap-2 px-2 text-sm data-[current=true]:bg-accent data-[current=true]:text-accent-foreground"
            data-current={current ? 'true' : undefined}
            aria-current={current ? 'page' : undefined}
            onClick={onSelect}
          >
            <RenderedIcon className="size-6 shrink-0" aria-hidden />
            <span className="min-w-0 truncate">{label}</span>
          </Button>
        )
      })}
    </>
  )
}
