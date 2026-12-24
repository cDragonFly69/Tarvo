import { Switch } from '@/components/ui/switch'
import { useTranslate } from '@/i18n/use-translate'
import type { UseTavroShieldPanelResult } from './use-tavro-shield-panel'

export function TavroShieldToggleGroup({
  panel
}: {
  panel: UseTavroShieldPanelResult
}): React.JSX.Element {
  const t = useTranslate()
  const { snapshot, saving } = panel
  return (
    <div className="space-y-2 rounded-lg border border-border/70 bg-background/60 px-2.5 py-2">
      <label className="flex cursor-pointer items-center justify-between gap-2">
        <span className="text-2xs text-foreground">
          {t(
            'components.native-chat.composer.shield.switchKillSwitch',
            'Pause if the proxy disconnects'
          )}
          <span className="block text-muted-foreground">
            {t(
              'components.native-chat.composer.shield.killHint',
              'Pause immediately to keep your real IP private.'
            )}
          </span>
        </span>
        <Switch
          size="compact"
          checked={snapshot.settings.killSwitchEnabled}
          disabled={saving}
          data-testid="shield-switch-killswitch"
          onCheckedChange={(checked) => void panel.updateSettings({ killSwitchEnabled: checked })}
        />
      </label>
      <label className="flex cursor-pointer items-center justify-between gap-2">
        <span className="text-2xs text-foreground">
          {t('components.native-chat.composer.shield.switchDriftGuard', 'Block IP changes')}
          <span className="block text-muted-foreground">
            {t(
              'components.native-chat.composer.shield.driftHint',
              'Pause if the exit region suddenly changes.'
            )}
          </span>
        </span>
        <Switch
          size="compact"
          checked={snapshot.settings.driftGuardEnabled}
          disabled={saving}
          data-testid="shield-switch-driftguard"
          onCheckedChange={(checked) => void panel.updateSettings({ driftGuardEnabled: checked })}
        />
      </label>
      <label className="flex cursor-pointer items-center justify-between gap-2">
        <span className="text-2xs text-foreground">
          {t('components.native-chat.composer.shield.switchPrivacy', 'Hide personal files')}
          <span className="block text-muted-foreground">
            {t(
              'components.native-chat.composer.shield.privacyHint',
              'Hide your desktop, documents and history and match the exit time zone.'
            )}
          </span>
        </span>
        <Switch
          size="compact"
          checked={snapshot.settings.privacySanitizeEnabled}
          disabled={saving}
          data-testid="shield-switch-privacy"
          onCheckedChange={(checked) =>
            void panel.updateSettings({ privacySanitizeEnabled: checked })
          }
        />
      </label>
    </div>
  )
}
