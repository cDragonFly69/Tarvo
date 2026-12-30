import { Button } from '@/components/ui/button'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { useSidebarActivityFocusMode } from '../worktree-list/listing/sidebar-activity-focus-mode'
import type { SidebarActivityFocusMode } from '../worktree-list/listing/sidebar-activity-focus-filter'

/** All, unread or active conversations, for the compact sidebar that has no filter row. */
export function SidebarActivityChoices({ onClose }: { onClose: () => void }): React.JSX.Element {
  const t = useTranslate()
  const { mode, setMode } = useSidebarActivityFocusMode()
  const choices: readonly { id: SidebarActivityFocusMode; label: string }[] = [
    { id: 'all', label: t('sidebar.activityFilter.all', 'All') },
    { id: 'unread', label: t('sidebar.activityFilter.unread', 'Unread') },
    { id: 'active', label: t('sidebar.activityFilter.active', 'Active') }
  ]
  const label = t('sidebar.projectPicker.showLabel', 'Show')
  return (
    <div className="flex flex-col gap-1 px-1">
      <span className="px-1 text-2xs font-medium text-muted-foreground">{label}</span>
      <ToggleGroup
        type="single"
        variant="segmented"
        size="sm"
        spacing={1}
        value={mode}
        onValueChange={(value) => {
          const next = choices.find((choice) => choice.id === value)
          if (next) {
            setMode(next.id)
          }
        }}
        aria-label={label}
        className="flex w-full justify-start"
      >
        {choices.map((choice) => (
          <ToggleGroupItem key={choice.id} value={choice.id} className="shrink-0">
            {choice.label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <Button
        type="button"
        variant="ghost-muted"
        size="xs"
        className="justify-start"
        onClick={() => {
          useAppStore.getState().setSidebarBody('agents')
          onClose()
        }}
      >
        {t('dashboard.sidebar.openActivity', 'View activity')}
      </Button>
    </div>
  )
}
