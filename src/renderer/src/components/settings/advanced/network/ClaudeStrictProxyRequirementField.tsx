import type { ManagedNetworkStatus } from '../../../../../../shared/network/managed-network'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { useTranslate } from '@/i18n/use-translate'

/** Saves at once, apart from the form, so an unsaved draft can never leave Claude unprotected. */
export function ClaudeStrictProxyRequirementField({
  required,
  save,
  onSaved,
  onError
}: {
  required: boolean
  save: (required: boolean) => Promise<ManagedNetworkStatus>
  onSaved: (status: ManagedNetworkStatus) => void
  onError: (message: string) => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className="flex items-center justify-between gap-4">
      <div className="space-y-1">
        <Label htmlFor="managed-claude-strict-required">
          {t('settings.managedNetwork.claudeRequiresStrict', 'Block Claude without strict proxy')}
        </Label>
        <p className="text-settings-detail text-muted-foreground">
          {t(
            'settings.managedNetwork.claudeRequiresStrictDetail',
            'While strict proxy is off, Tavro sends no Claude request. Turns on by itself the first time you use strict proxy.'
          )}
        </p>
      </div>
      <Switch
        id="managed-claude-strict-required"
        checked={required}
        onCheckedChange={(next) =>
          void save(next).then(onSaved, (reason: unknown) => onError(String(reason)))
        }
      />
    </div>
  )
}
