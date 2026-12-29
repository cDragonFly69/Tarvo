import type { ManagedNetworkSettings } from '../../../../../../shared/network/managed-network'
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
  onChange
}: {
  draft: ManagedNetworkSettings
  onChange: (next: Partial<ManagedNetworkSettings>) => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <>
      <div className="space-y-1.5">
        <Label htmlFor="managed-claude-ip-lock-policy">
          {t('settings.managedNetwork.claudeIpLockPolicy', 'Claude 出口 IP 锁定策略')}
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
    </>
  )
}
