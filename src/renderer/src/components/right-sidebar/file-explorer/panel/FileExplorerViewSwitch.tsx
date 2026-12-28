import type React from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import type { RightSidebarExplorerView } from '../../../../../../shared/ui-chrome/ui-chrome-types'

type FileExplorerViewSwitchProps = {
  view: RightSidebarExplorerView
  onSelectView: (view: RightSidebarExplorerView) => void
}

type ExplorerViewOption = {
  view: RightSidebarExplorerView
  label: string
  ariaLabel: string
}

export function FileExplorerViewSwitch({
  view,
  onSelectView
}: FileExplorerViewSwitchProps): React.JSX.Element {
  const t = useTranslate()
  const options: ExplorerViewOption[] = [
    {
      view: 'files',
      label: t('auto.components.right.sidebar.FileExplorerViewSwitch.c4e9a2b713', 'Files'),
      ariaLabel: t(
        'auto.components.right.sidebar.FileExplorerViewSwitch.b3c8f1a902',
        'Filter files by name'
      )
    },
    {
      view: 'search',
      label: t('auto.components.right.sidebar.FileExplorerNameFilter.7a9fb1e6aa', 'Contents'),
      ariaLabel: t(
        'auto.components.right.sidebar.FileExplorerToolbar.c1f3f3ec70',
        'Search file contents'
      )
    }
  ]

  return (
    <ToggleGroup
      variant="segmented-pill"
      size="xs"
      type="single"
      spacing={0.25}
      density="compact"
      value={view}
      onValueChange={(value) => {
        if (value === 'files' || value === 'search') {
          onSelectView(value)
        }
      }}
      aria-label={t(
        'auto.components.right.sidebar.FileExplorerViewSwitch.f8a2c4d1e0',
        'Explorer search mode'
      )}
      data-ignore-file-explorer-keys="true"
    >
      {options.map((option) => (
        <ToggleGroupItem key={option.view} value={option.view} aria-label={option.ariaLabel}>
          {option.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}
