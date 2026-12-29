import { useState } from 'react'
import { Trash2 } from 'lucide-react'
import type {
  ClaudeAccountProxyConfig,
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

export function ManagedClaudeAccountProxiesCard({
  claudeAccounts,
  accountProxies,
  onChange
}: {
  claudeAccounts: { id: string; label: string }[]
  accountProxies: ManagedNetworkSettings['claudeAccountProxies']
  onChange: (next: ManagedNetworkSettings['claudeAccountProxies']) => void
}): React.JSX.Element {
  const t = useTranslate()
  const [newAccountId, setNewAccountId] = useState('')
  const entries = Object.entries(accountProxies)

  return (
    <div
      data-settings-section="claude-account-proxies"
      data-testid="managed-claude-account-proxies"
      className="space-y-2 rounded-lg border border-border/70 bg-muted/20 p-3"
    >
      <div className="space-y-0.5">
        <p className="text-xs font-medium text-foreground">
          {t(
            'settings.managedNetwork.claudeAccountProxiesTitle',
            'Set a proxy for each Claude account'
          )}
        </p>
        <p className="text-settings-detail text-muted-foreground">
          {t(
            'settings.managedNetwork.claudeAccountProxiesDetail',
            'Unassigned accounts use the settings above. If you add a first proxy, traffic passes through it before reaching the exit proxy.'
          )}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {claudeAccounts.length > 0 ? (
          <Select
            value=""
            onValueChange={(accountId) => {
              if (!accountId || accountProxies[accountId]) {
                return
              }
              onChange({
                ...accountProxies,
                [accountId]: { enabled: true, proxyUrl: '', upstreamProxyUrl: '' }
              })
            }}
          >
            <SelectTrigger className="h-8 w-56">
              <SelectValue
                placeholder={t('settings.managedNetwork.chooseAccount', 'Select a Claude account…')}
              />
            </SelectTrigger>
            <SelectContent>
              {claudeAccounts.map((acc) => (
                <SelectItem key={acc.id} value={acc.id}>
                  {acc.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : null}
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <Input
            value={newAccountId}
            onChange={(event) => setNewAccountId(event.target.value)}
            placeholder={t('settings.managedNetwork.accountId', 'Existing account ID')}
            className="h-8 w-44"
            autoComplete="off"
            spellCheck={false}
          />
          <Button
            type="button"
            size="xs"
            variant="outline"
            disabled={!newAccountId.trim()}
            onClick={() => {
              const id = newAccountId.trim()
              if (!id) {
                return
              }
              onChange({
                ...accountProxies,
                [id]: accountProxies[id] ?? { enabled: true, proxyUrl: '', upstreamProxyUrl: '' }
              })
              setNewAccountId('')
            }}
          >
            {t('settings.managedNetwork.addBinding', 'Add account')}
          </Button>
        </div>
      </div>
      {entries.length > 0 ? (
        <div className="space-y-2 pt-1">
          {entries.map(([accountId, entry]) => {
            const accountLabel = claudeAccounts.find((a) => a.id === accountId)?.label ?? accountId
            const updateEntry = (patch: Partial<ClaudeAccountProxyConfig>): void => {
              onChange({
                ...accountProxies,
                [accountId]: { ...entry, ...patch }
              })
            }
            return (
              <div
                key={accountId}
                className="space-y-2 rounded-md border border-border/60 bg-background/70 p-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-xs font-medium text-foreground">
                    {accountLabel}
                  </span>
                  <div className="flex items-center gap-2">
                    <Switch
                      aria-label={t(
                        'settings.managedNetwork.enableBinding',
                        'Enable separate proxy for {{name}}',
                        { name: accountLabel }
                      )}
                      checked={entry.enabled !== false}
                      onCheckedChange={(enabled) => updateEntry({ enabled })}
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label={t(
                        'settings.managedNetwork.removeBinding',
                        'Remove proxy for {{name}}',
                        { name: accountLabel }
                      )}
                      onClick={() => {
                        const next = { ...accountProxies }
                        delete next[accountId]
                        onChange(next)
                      }}
                    >
                      <Trash2 className="size-3.5 text-muted-foreground" aria-hidden />
                    </Button>
                  </div>
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  <div className="space-y-1">
                    <Label variant="settings">
                      {t('settings.managedNetwork.accountExit', 'Exit proxy')}
                    </Label>
                    <Input
                      type="password"
                      value={entry.proxyUrl}
                      variant="code"
                      autoComplete="new-password"
                      spellCheck={false}
                      placeholder={t(
                        'settings.managedNetwork.proxySample',
                        'http://127.0.0.1:7897 or socks5://...'
                      )}
                      onChange={(event) => updateEntry({ proxyUrl: event.target.value })}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label variant="settings">
                      {t('settings.managedNetwork.firstHop', 'First proxy (optional)')}
                    </Label>
                    <Input
                      type="password"
                      value={entry.upstreamProxyUrl}
                      variant="code"
                      autoComplete="new-password"
                      spellCheck={false}
                      placeholder={t(
                        'settings.managedNetwork.hopSample',
                        'For example, http://127.0.0.1:7890'
                      )}
                      onChange={(event) => updateEntry({ upstreamProxyUrl: event.target.value })}
                    />
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      ) : (
        <p className="text-2xs text-muted-foreground">
          {t(
            'settings.managedNetwork.noBinding',
            'All Claude accounts currently use the settings above.'
          )}
        </p>
      )}
    </div>
  )
}
