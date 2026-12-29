import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import { useTranslate } from '@/i18n/use-translate'
import { SearchableSetting } from '../section-layout/SearchableSetting'
import { SettingsRow, SettingsSegmentedControl } from '../form-controls/SettingsFormControls'
import { getTopBarStyleEntry } from './appearance-sidebar-search'

export function TopBarStyleSetting({
  forceVisible,
  settings,
  updateSettings
}: {
  forceVisible?: boolean
  settings: GlobalSettings
  updateSettings: (updates: Partial<GlobalSettings>) => void
}) {
  const t = useTranslate()
  const entry = getTopBarStyleEntry()
  return (
    <SearchableSetting {...entry} forceVisible={forceVisible}>
      <SettingsRow
        label={entry.title}
        description={entry.description}
        control={
          <SettingsSegmentedControl<GlobalSettings['topBarStyle']>
            ariaLabel={entry.title}
            value={settings.topBarStyle}
            onChange={(topBarStyle) => updateSettings({ topBarStyle })}
            options={[
              { value: 'compact', label: t('workspaceBar.compact', 'Compact (default)') },
              { value: 'tabs', label: t('workspaceBar.tabs', 'Tab strip') }
            ]}
          />
        }
      />
    </SearchableSetting>
  )
}
