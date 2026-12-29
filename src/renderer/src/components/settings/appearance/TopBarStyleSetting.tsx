import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import { useTranslate } from '@/i18n/use-translate'
import { SearchableSetting } from '../section-layout/SearchableSetting'
import { SettingsRow, SettingsSegmentedControl } from '../form-controls/SettingsFormControls'
export function TopBarStyleSetting({
  settings,
  updateSettings
}: {
  settings: GlobalSettings
  updateSettings: (updates: Partial<GlobalSettings>) => void
}) {
  const t = useTranslate()
  const topBarTitle = t('workspaceBar.style', 'Top bar')
  return (
    <SearchableSetting title={topBarTitle}>
      <SettingsRow
        label={topBarTitle}
        control={
          <SettingsSegmentedControl<GlobalSettings['topBarStyle']>
            ariaLabel={topBarTitle}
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
