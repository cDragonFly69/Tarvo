import type {
  ManagedNetworkSettings,
  ManagedNetworkStatus
} from '../../../../../../shared/network/managed-network'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { useTranslate } from '@/i18n/use-translate'
import { ClaudeStrictProxyRequirementField } from './ClaudeStrictProxyRequirementField'

export function ManagedStrictProxyFields({
  api,
  draft,
  status,
  onChange,
  onStatus,
  onError
}: {
  api: NonNullable<Window['api']['settings']['managedNetwork']>
  draft: ManagedNetworkSettings
  status: ManagedNetworkStatus
  onChange: (next: Partial<ManagedNetworkSettings>) => void
  onStatus: (status: ManagedNetworkStatus) => void
  onError: (message: string) => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <>
      <div className="flex items-center justify-between gap-4">
        <div className="space-y-1">
          <Label htmlFor="managed-network-strict">
            {t('settings.managedNetwork.strict', 'Strict proxy protection')}
          </Label>
          <p className="text-settings-detail text-muted-foreground">
            {t(
              'settings.managedNetwork.strictDetail',
              'Routes protected desktop traffic through the configured IP. Chromium DNS prefetch, QUIC and direct WebRTC UDP are disabled. Local endpoints remain reachable.'
            )}
          </p>
        </div>
        <Switch
          id="managed-network-strict"
          checked={draft.strictProxy}
          onCheckedChange={(strictProxy) => onChange({ strictProxy })}
        />
      </div>
      {draft.strictProxy && (
        <div className="space-y-1.5">
          <Label htmlFor="managed-network-proxy">
            {t('settings.managedNetwork.strictUrl', 'Strict proxy URL')}
          </Label>
          <Input
            id="managed-network-proxy"
            placeholder={t('settings.managedNetwork.proxyExample', 'http://127.0.0.1:7897')}
            value={draft.proxyUrl}
            variant="code"
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => onChange({ proxyUrl: event.target.value })}
          />
        </div>
      )}
      {api.requireClaudeStrictProxy && (
        <ClaudeStrictProxyRequirementField
          required={status.claudeRequiresStrictProxy === true}
          save={api.requireClaudeStrictProxy}
          onSaved={onStatus}
          onError={onError}
        />
      )}
    </>
  )
}
