import { useState } from 'react'
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  RefreshCw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  ShieldOff
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { TavroShieldBlockedCard } from './TavroShieldBlockedCard'
import { TavroShieldHealthCard } from './TavroShieldHealthCard'
import { TavroShieldNodeManager } from './TavroShieldNodeManager'
import type { ShieldChipTone, ShieldTier } from './shield-panel-types'
import { formatShieldEngineLabel } from './shield-panel-view-model'
import type { UseTavroShieldPanelResult } from './use-tavro-shield-panel'

type TavroShieldPopoverProps = {
  panel: UseTavroShieldPanelResult
}

function statusBadgeMeta(
  tone: ShieldChipTone,
  t: ReturnType<typeof useTranslate>
): { label: string; variant: 'success' | 'warning' | 'destructive' | 'secondary' } {
  switch (tone) {
    case 'protected':
      return {
        label: t('components.native-chat.composer.shield.statusProtected', 'Protected'),
        variant: 'success'
      }
    case 'stale':
      return {
        label: t('components.native-chat.composer.shield.statusStale', 'Check overdue'),
        variant: 'warning'
      }
    case 'blocked':
      return {
        label: t('components.native-chat.composer.shield.statusBlocked', 'Blocked'),
        variant: 'destructive'
      }
    case 'off':
      return {
        label: t('components.native-chat.composer.shield.statusOff', 'Off'),
        variant: 'secondary'
      }
  }
}

export function TavroShieldPopover({ panel }: TavroShieldPopoverProps): React.JSX.Element {
  const t = useTranslate()
  const {
    snapshot,
    chipTone,
    isStale,
    probing,
    saving,
    autoConfiguring,
    launchingVm,
    vmSetupProgress,
    testingNodeId,
    error,
    actionNotice
  } = panel
  const [copied, setCopied] = useState(false)
  const [nodesExpanded, setNodesExpanded] = useState(false)

  const engineLabel = formatShieldEngineLabel(snapshot.engine)
  const badge = statusBadgeMeta(chipTone, t)

  const handleCopyReport = async (): Promise<void> => {
    const report = await panel.exportReport()
    try {
      await navigator.clipboard?.writeText(report)
    } catch {
      // Clipboard may be unavailable in headless tests; still mark feedback
    }
    setCopied(true)
    setTimeout(() => setCopied(false), 1_500)
  }

  const tiers: readonly { id: ShieldTier; label: string }[] = [
    { id: 'off', label: t('components.native-chat.composer.shield.tierOff', 'Off') },
    {
      id: 'standard',
      label: t('components.native-chat.composer.shield.tierStandard', 'Standard')
    },
    {
      id: 'container',
      label: t('components.native-chat.composer.shield.tierContainer', 'Full isolation')
    }
  ]

  const HeaderIcon =
    chipTone === 'blocked'
      ? ShieldAlert
      : chipTone === 'protected'
        ? ShieldCheck
        : chipTone === 'off'
          ? ShieldOff
          : Shield

  return (
    <div
      data-testid="tavro-shield-popover"
      className="w-[348px] max-w-[calc(100vw-2rem)] space-y-3 text-xs text-foreground"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-center gap-1.5">
            <HeaderIcon
              className={cn(
                'size-4 shrink-0',
                chipTone === 'protected' && 'text-status-success',
                chipTone === 'stale' && 'text-status-warning-text',
                chipTone === 'blocked' && 'text-destructive',
                chipTone === 'off' && 'text-muted-foreground'
              )}
              aria-hidden
            />
            <span className="font-semibold tracking-tight text-foreground">Tavro Shield</span>
            <Badge variant={badge.variant} size="network" data-testid="shield-status-badge">
              {badge.label}
            </Badge>
          </div>
          <p
            className="truncate text-2xs text-muted-foreground"
            data-testid="shield-engine-account"
          >
            {engineLabel} · {snapshot.account.label}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-0.5">
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            disabled={probing}
            aria-label={t(
              'components.native-chat.composer.shield.refreshProbe',
              'Refresh health check'
            )}
            title={t('components.native-chat.composer.shield.refreshProbe', 'Refresh health check')}
            data-testid="shield-refresh-btn"
            onClick={() => void panel.probeHealth()}
          >
            <RefreshCw className={cn('size-3.5', probing && 'animate-spin')} aria-hidden />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            aria-label={t('components.native-chat.composer.shield.copyReport', 'Copy diagnostics')}
            data-testid="shield-copy-report-btn"
            onClick={() => void handleCopyReport()}
            className="h-6 gap-1 px-1.5 text-2xs text-muted-foreground hover:text-foreground"
          >
            {copied ? (
              <Check className="size-3 text-status-success" aria-hidden />
            ) : (
              <Copy className="size-3" aria-hidden />
            )}
            <span>
              {copied
                ? t('components.native-chat.composer.shield.copied', 'Copied')
                : t('components.native-chat.composer.shield.diagnosticBtn', 'Copy diagnostics')}
            </span>
          </Button>
        </div>
      </div>

      {error && (
        <p
          role="alert"
          className="rounded-md bg-destructive/10 px-2.5 py-1.5 text-2xs text-destructive"
        >
          {error}
        </p>
      )}

      <TavroShieldHealthCard
        snapshot={snapshot}
        isStale={isStale}
        probing={probing}
        saving={saving}
        onProbeHealth={panel.probeHealth}
        onTrustNewExit={panel.trustNewExit}
      />

      <TavroShieldBlockedCard
        snapshot={snapshot}
        probing={probing}
        saving={saving}
        autoConfiguring={autoConfiguring}
        launchingVm={launchingVm}
        vmSetupProgress={vmSetupProgress}
        actionNotice={actionNotice}
        onAutoConfigureProxy={panel.autoConfigureProxy}
        onOpenManualAdd={() => setNodesExpanded(true)}
        onLaunchVmApp={panel.launchVmApp}
        onOpenVmInstallPage={panel.openVmInstallPage}
        onFallbackToStandard={panel.switchToStandardAndAutoConfigure}
        onProbeHealth={panel.probeHealth}
        onTrustNewExit={panel.trustNewExit}
      />

      <section className="space-y-2.5">
        <div
          role="radiogroup"
          aria-label={t('components.native-chat.composer.shield.tierGroup', 'Protection tier')}
          className="grid grid-cols-3 gap-1 rounded-lg bg-muted/60 p-1"
        >
          {tiers.map((tier) => {
            const active = snapshot.settings.tier === tier.id
            return (
              <button
                key={tier.id}
                type="button"
                role="radio"
                aria-checked={active}
                disabled={saving}
                data-testid={`shield-tier-${tier.id}`}
                onClick={() => void panel.updateSettings({ tier: tier.id })}
                className={cn(
                  'cursor-pointer rounded-md px-1.5 py-1 text-center text-2xs font-medium transition-colors duration-150 disabled:opacity-50',
                  active
                    ? 'bg-background text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {tier.label}
              </button>
            )
          })}
        </div>

        <p className="text-2xs text-muted-foreground" data-testid="shield-mode-description">
          {snapshot.settings.tier === 'off'
            ? t(
                'components.native-chat.composer.shield.offHint',
                'Use your usual network and file permissions.'
              )
            : snapshot.settings.tier === 'standard'
              ? t(
                  'components.native-chat.composer.shield.standardHint',
                  'For everyday use. Hide personal files and private keys and keep traffic on the proxy.'
                )
              : t(
                  'components.native-chat.composer.shield.containerHint',
                  'Run in a separate environment with access to the current project and a private device identity.'
                )}
          {snapshot.settings.tier === 'container' &&
            snapshot.vmRuntime &&
            !snapshot.vmRuntime.available && (
              <span className="block" data-testid="shield-vm-runtime-missing">
                {snapshot.vmRuntime.state === 'running'
                  ? t(
                      'components.native-chat.composer.shield.vmInit',
                      'Set up the isolated environment first.'
                    )
                  : t(
                      'components.native-chat.composer.shield.vmMissing',
                      'Start Docker or OrbStack on this computer first.'
                    )}
              </span>
            )}
        </p>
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
              onCheckedChange={(checked) =>
                void panel.updateSettings({ killSwitchEnabled: checked })
              }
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
              onCheckedChange={(checked) =>
                void panel.updateSettings({ driftGuardEnabled: checked })
              }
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
      </section>

      <section className="space-y-2 border-t border-border/70 pt-2.5">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor="shield-account-node-select"
            className="text-2xs font-medium text-muted-foreground"
          >
            {t('components.native-chat.composer.shield.accountNodeLabel', 'Route for this account')}
          </label>
          <select
            id="shield-account-node-select"
            data-testid="shield-account-node-select"
            disabled={saving}
            value={snapshot.account.boundNodeId ?? ''}
            onChange={(event) => void panel.bindAccount(event.target.value || null)}
            className="h-7 max-w-[190px] rounded-md border border-input bg-background px-2 text-2xs text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <option value="">
              {t('components.native-chat.composer.shield.followDefaultNode', 'Follow default')}
            </option>
            {snapshot.nodes.map((node) => (
              <option key={node.id} value={node.id}>
                {node.label} ({node.protocol.toUpperCase()})
              </option>
            ))}
          </select>
        </div>

        {snapshot.account.trustedExit && (
          <p
            data-testid="shield-account-trusted-exit"
            className="truncate font-mono text-3xs text-muted-foreground"
          >
            {t('components.native-chat.composer.shield.trustedExitPrefix', 'Trusted exit')}:{' '}
            {snapshot.account.trustedExit.ip} · {snapshot.account.trustedExit.country} ·{' '}
            {snapshot.account.trustedExit.asn}
          </p>
        )}

        <button
          type="button"
          data-testid="shield-toggle-node-manager"
          onClick={() => setNodesExpanded((prev) => !prev)}
          className="flex w-full cursor-pointer items-center justify-between rounded-md px-1 py-1 text-2xs font-medium text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground"
        >
          <span>
            {t('components.native-chat.composer.shield.manageNodes', 'Manage proxy routes')} (
            {snapshot.nodes.length})
          </span>
          {nodesExpanded ? (
            <ChevronDown className="size-3.5" aria-hidden />
          ) : (
            <ChevronRight className="size-3.5" aria-hidden />
          )}
        </button>

        {nodesExpanded && (
          <TavroShieldNodeManager
            nodes={snapshot.nodes}
            saving={saving}
            autoConfiguring={autoConfiguring}
            testingNodeId={testingNodeId}
            onAutoConfigureProxy={panel.autoConfigureProxy}
            onUpsertNode={panel.upsertNode}
            onDeleteNode={panel.deleteNode}
            onTestNode={panel.testNode}
          />
        )}
      </section>
    </div>
  )
}
