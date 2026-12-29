import { useState } from 'react'
import type {
  ClaudeLeakHealthReport,
  ManagedNetworkSettings
} from '../../../../../../shared/network/managed-network'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { useTranslate } from '@/i18n/use-translate'

export function ManagedClaudeProtectionFields({
  draft,
  savedNodeLock,
  addressChanged,
  health,
  checkingHealth,
  revision,
  activeSecret,
  secret,
  onSecret,
  restoreClaudeNode,
  onError,
  onRecheck,
  onChange
}: {
  draft: ManagedNetworkSettings
  savedNodeLock: ManagedNetworkSettings['claudeNodeLock']
  addressChanged: boolean
  health: ClaudeLeakHealthReport | null
  checkingHealth: boolean
  revision: number
  activeSecret: string
  secret: string
  onSecret: (value: string) => void
  restoreClaudeNode?: (revision: number, secret?: string) => Promise<boolean>
  onError: (message: string | undefined) => void
  onRecheck: () => void
  onChange: (next: Partial<ManagedNetworkSettings>) => void
}): React.JSX.Element {
  const t = useTranslate()
  const [restoring, setRestoring] = useState(false)
  const canRestore = Boolean(health?.canRestoreNode && restoreClaudeNode)
  const handleRestoreNode = (): void => {
    setRestoring(true)
    onError(undefined)
    void restoreClaudeNode?.(revision, activeSecret)
      .then(
        (ok) => {
          if (!ok) {
            onError(
              t(
                'settings.managedNetwork.claudeNodeRestoreFailed',
                'Could not switch back. Check the node in your proxy app.'
              )
            )
          }
        },
        () =>
          onError(
            t(
              'settings.managedNetwork.claudeNodeRestoreError',
              'Failed to switch back. Check the control address and secret.'
            )
          )
      )
      .finally(() => {
        setRestoring(false)
        onRecheck()
      })
  }
  return (
    <>
      <div className="space-y-1.5">
        <Label htmlFor="managed-claude-ip-lock-policy">
          {t('settings.managedNetwork.claudeIpLockPolicy', 'Claude exit IP lock')}
        </Label>
        <Select
          value={draft.claudeIpLockPolicy ?? 'strict-ip'}
          onValueChange={(claudeIpLockPolicy: ManagedNetworkSettings['claudeIpLockPolicy']) =>
            onChange({ claudeIpLockPolicy })
          }
        >
          <SelectTrigger id="managed-claude-ip-lock-policy" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="strict-ip">
              {t(
                'settings.managedNetwork.claudeIpLockStrict',
                'Lock to current exit IP (recommended)'
              )}
            </SelectItem>
            <SelectItem value="region-only">
              {t(
                'settings.managedNetwork.claudeIpLockRegion',
                'Allow IP changes within the same country'
              )}
            </SelectItem>
            <SelectItem value="off">
              {t('settings.managedNetwork.claudeIpLockOff', 'Do not restrict')}
            </SelectItem>
          </SelectContent>
        </Select>
        <p className="text-settings-detail text-muted-foreground">
          {t(
            'settings.managedNetwork.claudeIpLockDetail',
            'Automatically pauses Claude requests when the exit IP or country changes, helping avoid account risk checks.'
          )}
        </p>
      </div>
      <div className="flex items-center justify-between gap-4">
        <div className="space-y-1">
          <Label htmlFor="managed-claude-dns-guard">
            {t(
              'settings.managedNetwork.claudeDnsConsistencyGuard',
              'Exit region & DNS consistency check'
            )}
          </Label>
          <p className="text-settings-detail text-muted-foreground">
            {t(
              'settings.managedNetwork.claudeDnsConsistencyGuardDetail',
              'Automatically pauses Claude requests if the DNS exit country does not match your proxy country or falls in a restricted region.'
            )}
          </p>
        </div>
        <Switch
          id="managed-claude-dns-guard"
          checked={draft.claudeDnsConsistencyGuard !== false}
          onCheckedChange={(claudeDnsConsistencyGuard) => onChange({ claudeDnsConsistencyGuard })}
        />
      </div>
      <div className="flex items-center justify-between gap-4">
        <div className="space-y-1">
          <Label htmlFor="managed-claude-datacenter-ip-block">
            {t('settings.managedNetwork.claudeDatacenterIpBlock', 'Block data center IPs')}
          </Label>
          <p className="text-settings-detail text-muted-foreground">
            {t(
              'settings.managedNetwork.claudeDatacenterIpBlockDetail',
              'Pause Claude connections on data center or cloud IPs. When off, only show a warning.'
            )}
          </p>
        </div>
        <Switch
          id="managed-claude-datacenter-ip-block"
          checked={draft.claudeDatacenterIpBlock === true}
          onCheckedChange={(claudeDatacenterIpBlock) => onChange({ claudeDatacenterIpBlock })}
        />
      </div>
      <div className="flex items-center justify-between gap-4">
        <div className="space-y-1">
          <Label htmlFor="managed-claude-encrypted-dns">
            {t(
              'settings.managedNetwork.claudeEncryptedDnsFallback',
              'Encrypted domain lookup fallback'
            )}
          </Label>
          <p className="text-settings-detail text-muted-foreground">
            {t(
              'settings.managedNetwork.claudeEncryptedDnsFallbackDetail',
              'Look up Claude domains through an encrypted channel inside the proxy to avoid leaking your location via local plain-text lookups.'
            )}
          </p>
        </div>
        <Switch
          id="managed-claude-encrypted-dns"
          checked={draft.claudeEncryptedDnsFallback !== false}
          onCheckedChange={(claudeEncryptedDnsFallback) => onChange({ claudeEncryptedDnsFallback })}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="managed-claude-controller">
          {t(
            'settings.managedNetwork.claudeControllerTitle',
            'Prevent automatic proxy node switching'
          )}
        </Label>
        <p className="text-settings-detail text-muted-foreground">
          {t(
            'settings.managedNetwork.claudeControllerDetail',
            'Local proxy control port (optional). Leave blank to auto-detect local proxy apps, and save after editing. The secret is only used on this page.'
          )}
        </p>
        <div className="grid gap-2 sm:grid-cols-2">
          <Input
            id="managed-claude-controller"
            aria-label={t(
              'settings.managedNetwork.claudeControllerUrlLabel',
              'Proxy control address (optional)'
            )}
            placeholder={t(
              'settings.managedNetwork.claudeControllerUrlPlaceholder',
              'For example, http://127.0.0.1:9090'
            )}
            autoComplete="off"
            spellCheck={false}
            value={draft.claudeControllerUrl ?? ''}
            onChange={(event) => {
              onSecret('')
              onChange({ claudeControllerUrl: event.target.value, claudeNodeLock: undefined })
            }}
          />
          <Input
            type="password"
            autoComplete="new-password"
            aria-label={t(
              'settings.managedNetwork.claudeControllerSecretLabel',
              'Proxy control secret (optional)'
            )}
            placeholder={t(
              'settings.managedNetwork.claudeControllerSecretPlaceholder',
              'Proxy control secret (optional)'
            )}
            disabled={!draft.claudeControllerUrl?.trim()}
            maxLength={512}
            value={secret}
            onChange={(event) => onSecret(event.target.value)}
          />
        </div>
      </div>
      {!addressChanged && (draft.claudeNodeLock || health?.currentNode) && (
        <div className="flex flex-wrap items-center gap-2 text-settings-detail">
          {draft.claudeNodeLock ? (
            <>
              <span>
                {t('settings.managedNetwork.claudeNodeLockedLabel', 'Locked node: {{node}}', {
                  node: draft.claudeNodeLock.node
                })}
              </span>
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => onChange({ claudeNodeLock: undefined })}
              >
                {t('settings.managedNetwork.claudeNodeUnlock', 'Unlock node')}
              </Button>
              {canRestore && (
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  disabled={restoring || checkingHealth}
                  onClick={handleRestoreNode}
                >
                  {t('settings.managedNetwork.claudeNodeRestore', 'Switch back to locked node')}
                </Button>
              )}
            </>
          ) : (
            <Button
              type="button"
              disabled={checkingHealth}
              variant="outline"
              size="xs"
              onClick={() => onChange({ claudeNodeLock: health?.currentNode })}
            >
              {t('settings.managedNetwork.claudeNodeLockCurrent', 'Lock current node')}
            </Button>
          )}
          <span className="text-muted-foreground">
            {draft.claudeNodeLock !== savedNodeLock
              ? t(
                  'settings.managedNetwork.claudeNodeLockUnsavedHint',
                  'Save network settings to apply.'
                )
              : t(
                  'settings.managedNetwork.claudeNodeLockActiveHint',
                  'Warns if the node changes during checks; never switches automatically.'
                )}
          </span>
        </div>
      )}
    </>
  )
}
