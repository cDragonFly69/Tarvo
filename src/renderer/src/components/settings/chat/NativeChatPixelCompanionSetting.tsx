import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import {
  nativeChatShowsPixelCompanion,
  normalizeNativeChatPixelCompanionCount,
  type NativeChatPixelCompanionCount
} from '../../../../../shared/native-chat/settings/native-chat-appearance-settings'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '../../../store/index'
import {
  SettingsRow,
  SettingsSegmentedControl,
  SettingsSwitchRow
} from '../form-controls/SettingsFormControls'
import { matchesSettingsSearch } from '../search/settings-search'
import { SearchableSetting } from '../section-layout/SearchableSetting'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import {
  getChatPixelCompanionEntriesByKey,
  getChatPixelCompanionTitle
} from './chat-pixel-companion-search'

type PixelCompanionCountValue = '1' | '2' | '5'

function toCountNumber(value: PixelCompanionCountValue): NativeChatPixelCompanionCount {
  if (value === '1') {
    return 1
  }
  if (value === '2') {
    return 2
  }
  return 5
}

export function NativeChatPixelCompanionSetting({
  settings,
  updateSettings,
  forceVisible = false
}: {
  settings: GlobalSettings
  updateSettings: (updates: Partial<GlobalSettings>) => void
  forceVisible?: boolean
}): React.JSX.Element | null {
  const t = useTranslate()
  const query = useAppStore((state) => state.settingsSearchQuery)
  const entries = getChatPixelCompanionEntriesByKey()
  if (!forceVisible && !matchesSettingsSearch(query, Object.values(entries))) {
    return null
  }
  const enabled = nativeChatShowsPixelCompanion(settings)
  const count = normalizeNativeChatPixelCompanionCount(settings.nativeChatPixelCompanionCount)
  const countOptions: readonly { value: PixelCompanionCountValue; label: string }[] = [
    { value: '1', label: t('settings.chat.pixelCompanion.countOne', '1') },
    { value: '2', label: t('settings.chat.pixelCompanion.countTwo', '2') },
    { value: '5', label: t('settings.chat.pixelCompanion.countFive', '5') }
  ]

  return (
    <SettingsGroup id="chat-pixel-companion-group" title={getChatPixelCompanionTitle(t)}>
      <SearchableSetting
        {...entries.enabled}
        id={entries.enabled.targetSectionId}
        forceVisible={forceVisible}
        className="max-w-none"
      >
        <SettingsSwitchRow
          label={entries.enabled.title}
          description={entries.enabled.description}
          checked={enabled}
          ariaLabel={entries.enabled.title}
          onChange={() => updateSettings({ nativeChatPixelCompanion: !enabled })}
        />
      </SearchableSetting>
      {enabled ? (
        <SearchableSetting
          {...entries.count}
          id={entries.count.targetSectionId}
          forceVisible={forceVisible}
          className="max-w-none"
        >
          <SettingsRow
            label={entries.count.title}
            description={entries.count.description}
            control={
              <SettingsSegmentedControl
                value={String(count) as PixelCompanionCountValue}
                onChange={(next) =>
                  updateSettings({ nativeChatPixelCompanionCount: toCountNumber(next) })
                }
                options={countOptions}
                ariaLabel={entries.count.title}
              />
            }
          />
        </SearchableSetting>
      ) : null}
    </SettingsGroup>
  )
}
