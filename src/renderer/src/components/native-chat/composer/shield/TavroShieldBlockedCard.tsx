import { AlertCircle, Download, Loader2, Play, RefreshCw, ShieldCheck, Wand2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import type { ShieldSnapshot } from './shield-panel-types'

type BlockedReason = 'missing-proxy' | 'vm-not-running' | 'proxy-disconnected' | 'exit-drift'

type TavroShieldBlockedCardProps = {
  snapshot: ShieldSnapshot
  probing: boolean
  saving: boolean
  autoConfiguring: boolean
  launchingVm: boolean
  actionNotice: string | null
  onAutoConfigureProxy: () => Promise<void>
  onOpenManualAdd: () => void
  onLaunchVmApp: () => Promise<void>
  onOpenVmInstallPage: () => Promise<void>
  onFallbackToStandard: () => Promise<void>
  onProbeHealth: () => Promise<void>
  onTrustNewExit: () => Promise<void>
}

export function resolveShieldBlockedReason(snapshot: ShieldSnapshot): BlockedReason | null {
  if (snapshot.settings.tier === 'off') {
    return null
  }
  if (snapshot.nodes.length === 0) {
    return 'missing-proxy'
  }
  if (snapshot.settings.tier === 'container' && !snapshot.vmRuntime?.available) {
    return 'vm-not-running'
  }
  if (!snapshot.proxyConnected) {
    return 'proxy-disconnected'
  }
  if (snapshot.driftDetected) {
    return 'exit-drift'
  }
  return null
}

export function TavroShieldBlockedCard({
  snapshot,
  probing,
  saving,
  autoConfiguring,
  launchingVm,
  actionNotice,
  onAutoConfigureProxy,
  onOpenManualAdd,
  onLaunchVmApp,
  onOpenVmInstallPage,
  onFallbackToStandard,
  onProbeHealth,
  onTrustNewExit
}: TavroShieldBlockedCardProps): React.JSX.Element | null {
  const t = useTranslate()
  const reason = resolveShieldBlockedReason(snapshot)
  if (!reason) {
    return null
  }

  const busy = probing || saving || autoConfiguring || launchingVm
  const installedApp = snapshot.vmRuntime?.installedAppName
  const launchLabel =
    installedApp === 'OrbStack'
      ? t('components.native-chat.composer.shield.launchOrbStack', 'Start OrbStack')
      : installedApp === 'Docker'
        ? t('components.native-chat.composer.shield.launchDocker', 'Start Docker')
        : t('components.native-chat.composer.shield.launchVmGeneric', 'Start Docker / OrbStack')

  return (
    <section
      data-testid="shield-blocked-reason-card"
      data-reason={reason}
      className="space-y-2 rounded-lg border border-destructive/30 bg-destructive/8 p-2.5"
    >
      <div className="flex items-start gap-1.5 text-2xs text-destructive">
        <AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
        <p data-testid="shield-blocked-reason-text" className="font-medium leading-snug">
          {reason === 'missing-proxy' &&
            t(
              'components.native-chat.composer.shield.reasonMissingProxy',
              'No proxy route configured yet. Direct connections are paused.'
            )}
          {reason === 'vm-not-running' &&
            t(
              'components.native-chat.composer.shield.reasonVmNotRunning',
              'Local virtual environment is not running. Full isolation is paused.'
            )}
          {reason === 'proxy-disconnected' &&
            t(
              'components.native-chat.composer.shield.reasonProxyDisconnected',
              'Proxy disconnected. Sending is paused to prevent leaking your real IP.'
            )}
          {reason === 'exit-drift' &&
            t(
              'components.native-chat.composer.shield.reasonExitDrift',
              'Network exit changed. Sending is paused.'
            )}
        </p>
      </div>

      {actionNotice && (
        <p
          data-testid="shield-action-notice"
          className="rounded bg-background/70 px-2 py-1 text-2xs text-muted-foreground"
        >
          {actionNotice}
        </p>
      )}

      {reason === 'missing-proxy' && (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="xs"
            disabled={busy}
            data-testid="shield-auto-detect-proxy-btn"
            onClick={() => void onAutoConfigureProxy()}
            className="h-7 gap-1 px-2.5 text-2xs"
          >
            {autoConfiguring ? (
              <Loader2 className="size-3 animate-spin" aria-hidden />
            ) : (
              <Wand2 className="size-3" aria-hidden />
            )}
            {t(
              'components.native-chat.composer.shield.autoDetectProxyBtn',
              'Auto-detect local proxy'
            )}
          </Button>
          <button
            type="button"
            data-testid="shield-manual-add-node-link"
            onClick={onOpenManualAdd}
            className="cursor-pointer text-2xs text-muted-foreground underline underline-offset-2 transition-colors hover:text-foreground"
          >
            {t('components.native-chat.composer.shield.manualAddNodeLink', 'Add manually')}
          </button>
        </div>
      )}

      {reason === 'vm-not-running' && (
        <div className="flex flex-wrap items-center gap-1.5">
          {installedApp ? (
            <Button
              type="button"
              size="xs"
              disabled={busy}
              data-testid="shield-launch-vm-btn"
              onClick={() => void onLaunchVmApp()}
              className="h-7 gap-1 px-2.5 text-2xs"
            >
              {launchingVm ? (
                <Loader2 className="size-3 animate-spin" aria-hidden />
              ) : (
                <Play className="size-3" aria-hidden />
              )}
              {launchLabel}
            </Button>
          ) : (
            <Button
              type="button"
              size="xs"
              disabled={busy}
              data-testid="shield-install-vm-btn"
              onClick={() => void onOpenVmInstallPage()}
              className="h-7 gap-1 px-2.5 text-2xs"
            >
              <Download className="size-3" aria-hidden />
              {t(
                'components.native-chat.composer.shield.downloadOrbStack',
                'Download OrbStack (Recommended)'
              )}
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={busy}
            data-testid="shield-fallback-standard-btn"
            onClick={() => void onFallbackToStandard()}
            className="h-7 gap-1 px-2.5 text-2xs"
          >
            <ShieldCheck className="size-3" aria-hidden />
            {t(
              'components.native-chat.composer.shield.useStandardFirstBtn',
              'Use Standard protection'
            )}
          </Button>
        </div>
      )}

      {reason === 'proxy-disconnected' && (
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            size="xs"
            disabled={busy}
            data-testid="shield-reprobe-btn"
            onClick={() => void onProbeHealth()}
            className="h-7 gap-1 px-2.5 text-2xs"
          >
            <RefreshCw className={probing ? 'size-3 animate-spin' : 'size-3'} aria-hidden />
            {t('components.native-chat.composer.shield.reprobeBtn', 'Check again')}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={busy}
            data-testid="shield-redetect-proxy-btn"
            onClick={() => void onAutoConfigureProxy()}
            className="h-7 gap-1 px-2.5 text-2xs"
          >
            <Wand2 className="size-3" aria-hidden />
            {t('components.native-chat.composer.shield.redetectProxyBtn', 'Re-detect local proxy')}
          </Button>
        </div>
      )}

      {reason === 'exit-drift' && (
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            size="xs"
            disabled={busy}
            data-testid="shield-reason-trust-exit-btn"
            onClick={() => void onTrustNewExit()}
            className="h-7 gap-1 px-2.5 text-2xs"
          >
            {t('components.native-chat.composer.shield.trustCurrentExitBtn', 'Trust current exit')}
          </Button>
        </div>
      )}
    </section>
  )
}
