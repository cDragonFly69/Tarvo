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
                '未能切回，请检查代理软件中的节点。'
              )
            )
          }
        },
        () =>
          onError(
            t('settings.managedNetwork.claudeNodeRestoreError', '切回失败，请检查控制地址和密钥。')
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
      <div className="flex items-center justify-between gap-4">
        <div className="space-y-1">
          <Label htmlFor="managed-claude-encrypted-dns">
            {t('settings.managedNetwork.claudeEncryptedDnsFallback', '加密域名解析兜底')}
          </Label>
          <p className="text-settings-detail text-muted-foreground">
            {t(
              'settings.managedNetwork.claudeEncryptedDnsFallbackDetail',
              '开启后，代理层优先通过加密通道解析 Claude 域名，避免本机明文域名查询泄露位置。'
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
          {t('settings.managedNetwork.claudeControllerTitle', '代理软件防自动切节点')}
        </Label>
        <p className="text-settings-detail text-muted-foreground">
          {t(
            'settings.managedNetwork.claudeControllerDetail',
            '代理软件控制端口（可选）。留空会自动查找本机代理，填写后请保存网络设置。密钥只在本页使用。'
          )}
        </p>
        <div className="grid gap-2 sm:grid-cols-2">
          <Input
            id="managed-claude-controller"
            aria-label={t(
              'settings.managedNetwork.claudeControllerUrlLabel',
              '代理控制地址（可选）'
            )}
            placeholder={t(
              'settings.managedNetwork.claudeControllerUrlPlaceholder',
              '例如 http://127.0.0.1:9090'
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
              '代理控制密钥（可选）'
            )}
            placeholder={t(
              'settings.managedNetwork.claudeControllerSecretPlaceholder',
              '代理控制密钥（可选）'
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
                {t('settings.managedNetwork.claudeNodeLockedLabel', '锁定节点为「{{node}}」', {
                  node: draft.claudeNodeLock.node
                })}
              </span>
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => onChange({ claudeNodeLock: undefined })}
              >
                {t('settings.managedNetwork.claudeNodeUnlock', '解除锁定')}
              </Button>
              {canRestore && (
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  disabled={restoring || checkingHealth}
                  onClick={handleRestoreNode}
                >
                  {t('settings.managedNetwork.claudeNodeRestore', '切回锁定节点')}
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
              {t('settings.managedNetwork.claudeNodeLockCurrent', '锁定当前节点')}
            </Button>
          )}
          <span className="text-muted-foreground">
            {draft.claudeNodeLock !== savedNodeLock
              ? t('settings.managedNetwork.claudeNodeLockUnsavedHint', '保存网络设置后生效。')
              : t(
                  'settings.managedNetwork.claudeNodeLockActiveHint',
                  '体检时提醒节点变化，不会自动切换。'
                )}
          </span>
        </div>
      )}
    </>
  )
}
