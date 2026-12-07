import { translate } from '@/i18n/i18n'
import { createLocalizedCatalog } from '@/i18n/localized-catalog'
import type { Translate } from '@/i18n/use-translate'
import type { SettingsSearchEntry } from '../search/settings-search'

export function getChatPixelCompanionTitle(t: Translate = translate): string {
  return t('settings.chat.pixelCompanion.title', 'Chat pets')
}

export const getChatPixelCompanionEntriesByKey = createLocalizedCatalog(
  () =>
    ({
      enabled: {
        targetSectionId: 'chat-pixel-companion',
        title: translate('settings.chat.pixelCompanion.toggleTitle', 'Show chat pets'),
        description: translate(
          'settings.chat.pixelCompanion.toggleDescription',
          'Show interactive pixel pets above the chat input box.'
        ),
        keywords: [
          translate('settings.appearance.chat.title', 'Chat UI'),
          translate('settings.chat.pixelCompanion.title', 'Chat pets'),
          'pet',
          'pets',
          'mascot',
          'pixel',
          '宠物',
          '小宠物'
        ]
      },
      count: {
        targetSectionId: 'chat-pixel-companion-count',
        title: translate('settings.chat.pixelCompanion.countTitle', 'Pet count'),
        description: translate(
          'settings.chat.pixelCompanion.countDescription',
          'Choose how many pets appear above the chat input box.'
        ),
        keywords: [
          translate('settings.appearance.chat.title', 'Chat UI'),
          translate('settings.chat.pixelCompanion.title', 'Chat pets'),
          'pet',
          'count',
          '1',
          '2',
          '5',
          '宠物',
          '数量'
        ]
      }
    }) satisfies Record<string, SettingsSearchEntry>
)

export function getChatPixelCompanionSearchEntries(): SettingsSearchEntry[] {
  return Object.values(getChatPixelCompanionEntriesByKey())
}
