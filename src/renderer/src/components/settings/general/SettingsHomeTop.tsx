import { useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store/index'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { SettingsNavigationRow } from '../form-controls/SettingsNavigationRow'
import { SettingsUpdateCenterCard } from './SettingsUpdateCenterCard'

/** Settings › General quick entries for maintenance tasks; the account card lives in Tavro Account. */
export function SettingsHomeTop(): React.JSX.Element {
  const t = useTranslate()
  const [updateCenterOpen, setUpdateCenterOpen] = useState(false)
  return (
    <>
      <SettingsGroup
        title={t('settings.quickEntries.title', 'Quick actions')}
        description={t(
          'settings.quickEntries.description',
          'Plugins, update center, and diagnostics.'
        )}
        id="settings-quick-entries"
      >
        <SettingsNavigationRow
          title={t('settings.quickEntries.plugins', 'Plugins & extensions')}
          description={t(
            'settings.quickEntries.pluginsDescription',
            'Install and manage Tavro plugins and extensions.'
          )}
          onClick={() =>
            useAppStore.getState().openSettingsTarget({ pane: 'plugins', repoId: null })
          }
        />
        <SettingsNavigationRow
          title={t('settings.quickEntries.updateCenter', 'Downloads & updates')}
          description={t(
            'settings.quickEntries.updateCenterDescription',
            'Check for Tavro desktop and agent CLI updates.'
          )}
          onClick={() => setUpdateCenterOpen((open) => !open)}
        />
        <SettingsNavigationRow
          title={t('settings.quickEntries.diagnostics', 'Privacy & local diagnostics')}
          description={t(
            'settings.quickEntries.diagnosticsDescription',
            'Export local diagnostic files and review privacy details.'
          )}
          onClick={() =>
            useAppStore.getState().openSettingsTarget({ pane: 'privacy', repoId: null })
          }
        />
      </SettingsGroup>
      <SettingsUpdateCenterCard
        open={updateCenterOpen}
        onClose={() => setUpdateCenterOpen(false)}
      />
    </>
  )
}
