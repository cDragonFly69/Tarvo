import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import { useTranslate } from '@/i18n/use-translate'
import { SearchableSetting } from '../section-layout/SearchableSetting'
import { SettingsSwitchRow } from '../form-controls/SettingsFormControls'

export function OpticalChatSettings({
  settings,
  updateSettings
}: {
  settings: GlobalSettings
  updateSettings: (updates: Partial<GlobalSettings>) => void
}): React.JSX.Element {
  const t = useTranslate()
  const title = t('opticalAppearance.effects', 'Optical chat effects')
  const companion = t('opticalAppearance.companion', 'Pixel companion')
  return (
    <>
      <SearchableSetting title={title} keywords={['prism', 'optical', 'context', 'vial']}>
        <SettingsSwitchRow
          label={title}
          description={t(
            'opticalAppearance.description',
            'Liquid context meter and tactile model keys. Respects reduced visual effects and motion preferences.'
          )}
          checked={settings.nativeChatOpticalEffects !== false}
          onChange={() =>
            updateSettings({
              nativeChatOpticalEffects: settings.nativeChatOpticalEffects === false
            })
          }
        />
      </SearchableSetting>
      <SearchableSetting title={companion} keywords={['prism', 'mascot', 'pixel']}>
        <SettingsSwitchRow
          label={companion}
          checked={settings.nativeChatPixelCompanion !== false}
          onChange={() =>
            updateSettings({
              nativeChatPixelCompanion: settings.nativeChatPixelCompanion === false
            })
          }
        />
      </SearchableSetting>
    </>
  )
}
