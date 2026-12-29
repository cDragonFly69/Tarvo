import { useEffect, useState } from 'react'
import type {
  ManagedNetworkSettings,
  ManagedNetworkStatus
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
import { Textarea } from '@/components/ui/textarea'
import { useTranslate } from '@/i18n/use-translate'
import { SearchableSetting } from '../../section-layout/SearchableSetting'
import { SettingsGroupDisclosure } from '../../section-layout/SettingsGroupDisclosure'
import { ManagedNetworkConnections } from './ManagedNetworkConnections'
import { getManagedNetworkSearchEntry } from './advanced-network-search'

export function ManagedNetworkSettingsSection(): React.JSX.Element {
  const t = useTranslate()
  const [configOpen, setConfigOpen] = useState(false)
  const [connectionsOpen, setConnectionsOpen] = useState(false)
  const api = window.api.settings.managedNetwork

  return (
    <SearchableSetting {...getManagedNetworkSearchEntry()}>
      {api ? (
        <>
          <SettingsGroupDisclosure
            label={t('settings.managedNetwork.protection', 'DNS protection and Claude proxy')}
            open={configOpen}
            onOpenChange={setConfigOpen}
            flush
          >
            <ManagedNetworkForm api={api} />
          </SettingsGroupDisclosure>
          <SettingsGroupDisclosure
            label={t('settings.managedNetwork.connections', 'Network connections')}
            open={connectionsOpen}
            onOpenChange={setConnectionsOpen}
            flush
          >
            {connectionsOpen && <ManagedNetworkConnections getConnections={api.connections} />}
          </SettingsGroupDisclosure>
        </>
      ) : (
        <p className="py-3 text-settings-detail text-muted-foreground">
          {t(
            'settings.managedNetwork.desktopOnly',
            'Managed network controls are available in the desktop app.'
          )}
        </p>
      )}
    </SearchableSetting>
  )
}

type SettingsApi = NonNullable<Window['api']['settings']['managedNetwork']>

function ManagedNetworkForm({ api }: { api: SettingsApi }): React.JSX.Element {
  const t = useTranslate()
  const [status, setStatus] = useState<ManagedNetworkStatus>()
  const [draft, setDraft] = useState<ManagedNetworkSettings>()
  const [blockedHosts, setBlockedHosts] = useState('')
  const [loadCount, setLoadCount] = useState(0)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string>()

  useEffect(() => {
    let current = true
    void api.get().then(
      (result) => {
        if (!current) {
          return
        }
        setStatus(result)
        setDraft(result.settings)
        setBlockedHosts(result.settings.blockedHosts.join('\n'))
        setError(undefined)
      },
      (reason: unknown) => {
        if (current) {
          setError(String(reason))
        }
      }
    )
    return () => {
      current = false
    }
  }, [api, loadCount])

  if (!draft || !status) {
    return (
      <div className="space-y-2 pb-3 text-settings-detail text-muted-foreground">
        <p role={error ? 'alert' : 'status'}>
          {error ?? t('settings.managedNetwork.loading', 'Reading network settings…')}
        </p>
        {error && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setLoadCount(loadCount + 1)}
          >
            {t('settings.managedNetwork.retry', 'Retry')}
          </Button>
        )}
      </div>
    )
  }

  const change = (next: Partial<ManagedNetworkSettings>): void => {
    setDraft({ ...draft, ...next })
    setSaved(false)
  }
  const restartRequired = status.settings.strictProxy !== status.protectionActive

  return (
    <form
      className="space-y-3 pb-4"
      onSubmit={(event) => {
        event.preventDefault()
        setSaving(true)
        setSaved(false)
        setError(undefined)
        void api
          .save({
            settings: {
              ...draft,
              blockedHosts: blockedHosts
                .split(/[\n,;]/)
                .map((item) => item.trim())
                .filter(Boolean)
            },
            revision: status.revision
          })
          .then(
            (result) => {
              setStatus(result)
              setDraft(result.settings)
              setBlockedHosts(result.settings.blockedHosts.join('\n'))
              setSaved(true)
            },
            (reason: unknown) => setError(String(reason))
          )
          .finally(() => setSaving(false))
      }}
    >
      <fieldset className="space-y-3" disabled={saving}>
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
            onCheckedChange={(strictProxy) => change({ strictProxy })}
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
              onChange={(event) => change({ proxyUrl: event.target.value })}
            />
          </div>
        )}
        <div className="space-y-1.5">
          <Label htmlFor="managed-claude-proxy-mode">
            {t('settings.managedNetwork.claudeMode', 'Claude proxy for this desktop')}
          </Label>
          <Select
            value={draft.claudeProxy.mode}
            onValueChange={(mode: ManagedNetworkSettings['claudeProxy']['mode']) =>
              change({ claudeProxy: { ...draft.claudeProxy, mode } })
            }
          >
            <SelectTrigger id="managed-claude-proxy-mode" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="auto">
                {t('settings.managedNetwork.auto', 'Auto-protect Claude sessions (recommended)')}
              </SelectItem>
              <SelectItem value="inherit">
                {t('settings.managedNetwork.inherit', 'Use current network settings')}
              </SelectItem>
              <SelectItem value="proxy">
                {t('settings.managedNetwork.dedicated', 'Use a dedicated proxy')}
              </SelectItem>
              <SelectItem value="direct">
                {t('settings.managedNetwork.direct', 'Connect directly')}
              </SelectItem>
            </SelectContent>
          </Select>
          <p className="text-settings-detail text-muted-foreground">
            {t(
              'settings.managedNetwork.claudeScope',
              'Applies to Claude requests made by this desktop and to new local Claude launches. Restart existing Claude sessions to pick up changes. SSH and WSL run on separate hosts.'
            )}
          </p>
        </div>
        {(draft.claudeProxy.mode === 'proxy' || draft.claudeProxy.mode === 'auto') && (
          <div className="space-y-1.5">
            <Label htmlFor="managed-claude-proxy">
              {draft.claudeProxy.mode === 'auto'
                ? t('settings.managedNetwork.claudeUrlOptional', 'Claude proxy override (optional)')
                : t('settings.managedNetwork.claudeUrl', 'Claude proxy URL')}
            </Label>
            <Input
              id="managed-claude-proxy"
              placeholder={
                draft.claudeProxy.mode === 'auto'
                  ? t(
                      'settings.managedNetwork.autoProxyExample',
                      'Leave blank to auto-detect system proxy (e.g. http://127.0.0.1:7890)'
                    )
                  : t('settings.managedNetwork.proxyExample', 'http://127.0.0.1:7897')
              }
              value={draft.claudeProxy.url}
              variant="code"
              autoComplete="off"
              spellCheck={false}
              onChange={(event) =>
                change({ claudeProxy: { ...draft.claudeProxy, url: event.target.value } })
              }
            />
          </div>
        )}
        <div className="space-y-1.5">
          <Label htmlFor="managed-claude-ip-lock-policy">
            {t('settings.managedNetwork.claudeIpLockPolicy', 'Claude 出口 IP 锁定策略')}
          </Label>
          <Select
            value={draft.claudeIpLockPolicy ?? 'strict-ip'}
            onValueChange={(claudeIpLockPolicy: ManagedNetworkSettings['claudeIpLockPolicy']) =>
              change({ claudeIpLockPolicy })
            }
          >
            <SelectTrigger id="managed-claude-ip-lock-policy" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="strict-ip">
                {t('settings.managedNetwork.claudeIpLockStrict', '固定当前出口 IP（推荐）')}
              </SelectItem>
              <SelectItem value="region-only">
                {t('settings.managedNetwork.claudeIpLockRegion', '仅允许同国家切换')}
              </SelectItem>
              <SelectItem value="off">
                {t('settings.managedNetwork.claudeIpLockOff', '不限制')}
              </SelectItem>
            </SelectContent>
          </Select>
          <p className="text-settings-detail text-muted-foreground">
            {t(
              'settings.managedNetwork.claudeIpLockDetail',
              '出口 IP 或所在国家发生变化时自动暂停 Claude 请求，防止频繁切换节点触发账号风控。'
            )}
          </p>
        </div>
        <div className="flex items-center justify-between gap-4">
          <div className="space-y-1">
            <Label htmlFor="managed-claude-dns-guard">
              {t('settings.managedNetwork.claudeDnsConsistencyGuard', '出口地区与 DNS 一致性保护')}
            </Label>
            <p className="text-settings-detail text-muted-foreground">
              {t(
                'settings.managedNetwork.claudeDnsConsistencyGuardDetail',
                '检测到 DNS 出口国家与代理出口不一致，或出口落入受限地区时，自动暂停 Claude 请求。'
              )}
            </p>
          </div>
          <Switch
            id="managed-claude-dns-guard"
            checked={draft.claudeDnsConsistencyGuard !== false}
            onCheckedChange={(claudeDnsConsistencyGuard) => change({ claudeDnsConsistencyGuard })}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="managed-network-blocked">
            {t('settings.managedNetwork.blockedHosts', 'Blocked domains and IP addresses')}
          </Label>
          <Textarea
            id="managed-network-blocked"
            variant="code"
            rows={2}
            value={blockedHosts}
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => {
              setBlockedHosts(event.target.value)
              setSaved(false)
            }}
          />
          <p className="text-settings-detail text-muted-foreground">
            {t(
              'settings.managedNetwork.blockedHostsDetail',
              'Managed connections only. Separate addresses with new lines or commas.'
            )}
          </p>
        </div>
      </fieldset>
      {error && (
        <p role="alert" className="break-words text-settings-detail text-destructive">
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" type="submit" disabled={saving}>
          {t('settings.managedNetwork.save', 'Save network settings')}
        </Button>
        {error && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={saving}
            onClick={() => setLoadCount((current) => current + 1)}
          >
            {t('settings.managedNetwork.reload', 'Reload saved settings')}
          </Button>
        )}
        <p role="status" className="text-settings-detail text-muted-foreground">
          {restartRequired
            ? t(
                'settings.managedNetwork.restartRequired',
                'Restart Tavro to apply the change in DNS protection.'
              )
            : saved
              ? t('settings.managedNetwork.saved', 'Settings saved.')
              : null}
        </p>
        {restartRequired && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() =>
              void window.api.app.relaunch().catch((reason: unknown) => setError(String(reason)))
            }
          >
            {t('settings.managedNetwork.restart', 'Restart Tavro')}
          </Button>
        )}
      </div>
    </form>
  )
}
