import { AlertTriangle, Globe, RefreshCw } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import type {
  ShieldCheckId,
  ShieldCheckStatus,
  ShieldExitDetails,
  ShieldSnapshot
} from './shield-panel-types'

function checkDotClass(status: ShieldCheckStatus): string {
  switch (status) {
    case 'ok':
      return 'bg-status-success'
    case 'warn':
      return 'bg-status-warning'
    case 'error':
      return 'bg-destructive'
    case 'off':
      return 'bg-muted-foreground/40'
  }
}

function checkLabel(id: ShieldCheckId, t: ReturnType<typeof useTranslate>): string {
  switch (id) {
    case 'seatbelt':
      return t('components.native-chat.composer.shield.checkSeatbelt', 'Files & network')
    case 'killSwitch':
      return t('components.native-chat.composer.shield.checkKillSwitch', 'Disconnect protection')
    case 'dns':
      return t('components.native-chat.composer.shield.checkDns', 'DNS Leak Guard')
    case 'ipv6':
      return t('components.native-chat.composer.shield.checkIpv6', 'IPv6 Leak Guard')
  }
}

function formatExitLine(exit: ShieldExitDetails): string {
  const geo = exit.region ? `${exit.country} · ${exit.region}` : exit.country
  return `${geo} · ${exit.asn} · ${exit.org}`
}

type TavroShieldHealthCardProps = {
  snapshot: ShieldSnapshot
  isStale: boolean
  probing: boolean
  saving: boolean
  onProbeHealth: () => Promise<void>
  onTrustNewExit: () => Promise<void>
}

export function TavroShieldHealthCard({
  snapshot,
  isStale,
  probing,
  saving,
  onProbeHealth,
  onTrustNewExit
}: TavroShieldHealthCardProps): React.JSX.Element {
  const t = useTranslate()
  const ispBadgeLabel =
    snapshot.exit?.ispKind === 'datacenter'
      ? t('components.native-chat.composer.shield.ispDatacenter', 'Datacenter IP')
      : snapshot.exit?.ispKind === 'residential'
        ? t('components.native-chat.composer.shield.ispResidential', 'Residential ISP')
        : null

  return (
    <section
      data-testid="shield-exit-card"
      className="space-y-2 rounded-lg border border-border/80 bg-muted/35 p-2.5 transition-opacity duration-150"
    >
      <div
        className={cn(
          'space-y-1 transition-opacity duration-150',
          isStale && snapshot.settings.tier !== 'off' && 'opacity-65'
        )}
        data-testid="shield-exit-summary"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <Globe className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
            <span className="truncate font-mono text-[11px] font-medium text-foreground">
              {snapshot.exit
                ? snapshot.exit.ip
                : t(
                    'components.native-chat.composer.shield.exitPending',
                    'Network exit not checked yet'
                  )}
            </span>
          </div>
          {ispBadgeLabel && (
            <Badge
              variant={snapshot.exit?.ispKind === 'datacenter' ? 'warning' : 'success'}
              size="network"
              data-testid="shield-isp-badge"
            >
              {ispBadgeLabel}
            </Badge>
          )}
        </div>
        {snapshot.exit && (
          <p className="truncate pl-5 text-[11px] text-muted-foreground">
            {formatExitLine(snapshot.exit)}
          </p>
        )}
      </div>

      {snapshot.settings.tier === 'container' && snapshot.vmRuntime?.available && (
        <p data-testid="shield-vm-runtime-ready" className="text-2xs text-muted-foreground">
          {t('components.native-chat.composer.shield.vmReady', 'Isolation ready')}
          {snapshot.vmRuntime.networkMode === 'transparent-tun' &&
            ` · ${t('components.native-chat.composer.shield.tunMode', 'All traffic via proxy')}`}
          {snapshot.vmRuntime.identityHostname && ` · ${snapshot.vmRuntime.identityHostname}`}
        </p>
      )}
      {isStale && snapshot.settings.tier !== 'off' && (
        <button
          type="button"
          data-testid="shield-stale-hint"
          onClick={() => void onProbeHealth()}
          className="flex w-full cursor-pointer items-center justify-between rounded bg-status-warning-background px-2 py-1 text-left text-[11px] text-status-warning-text transition-colors hover:opacity-90"
        >
          <span>
            {t('components.native-chat.composer.shield.staleHint', '30m+ ago · Click to re-probe')}
          </span>
          <RefreshCw className={cn('size-3', probing && 'animate-spin')} aria-hidden />
        </button>
      )}

      {snapshot.driftDetected && (
        <div
          data-testid="shield-drift-banner"
          className="space-y-1.5 rounded-md border border-destructive/30 bg-destructive/10 p-2"
        >
          <div className="flex items-start gap-1.5 text-[11px] text-destructive">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="font-medium">
                {t(
                  'components.native-chat.composer.shield.driftTitle',
                  'Your network exit changed'
                )}
              </p>
              {snapshot.trustedExit && snapshot.exit && (
                <p className="text-[10px] opacity-90">
                  {snapshot.trustedExit.country} ({snapshot.trustedExit.asn}) →{' '}
                  {snapshot.exit.country} ({snapshot.exit.asn})
                </p>
              )}
            </div>
          </div>
          <Button
            type="button"
            size="xs"
            variant="outline"
            disabled={saving}
            data-testid="shield-trust-new-exit-btn"
            onClick={() => void onTrustNewExit()}
            className="h-6 w-full border-destructive/40 bg-background/90 text-[11px] text-foreground hover:bg-background"
          >
            {t('components.native-chat.composer.shield.trustNewExit', 'Trust new exit')}
          </Button>
        </div>
      )}

      <div className="grid grid-cols-2 gap-1.5 pt-0.5" data-testid="shield-checks-grid">
        {snapshot.checks.map((item) => (
          <div
            key={item.id}
            data-testid={`shield-check-${item.id}`}
            data-status={item.status}
            className="flex items-center gap-1.5 rounded-md border border-border/50 bg-background/70 px-2 py-1"
          >
            <span
              aria-hidden
              className={cn('size-1.5 shrink-0 rounded-full', checkDotClass(item.status))}
            />
            <span className="truncate text-[10px] font-medium text-foreground/90">
              {checkLabel(item.id, t)}
            </span>
          </div>
        ))}
      </div>
    </section>
  )
}
