import { AlertCircle, Download, Loader2, Play, RefreshCw, ShieldCheck, Wand2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import type { ShieldVmSetupProgress } from '../../../../../../shared/security/shield-types'
import type { ShieldSnapshot } from './shield-panel-types'

type BlockedReason = 'missing-proxy' | 'vm-not-running' | 'proxy-disconnected' | 'exit-drift'

type TavroShieldBlockedCardProps = {
  snapshot: ShieldSnapshot
  probing: boolean
  saving: boolean
  autoConfiguring: boolean
  launchingVm: boolean
  vmSetupProgress: ShieldVmSetupProgress | null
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
  if (snapshot.settings.tier === 'container' && !snapshot.vmRuntime?.available) {
    return 'vm-not-running'
  }
  if (snapshot.nodes.length === 0) {
    return 'missing-proxy'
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
  vmSetupProgress,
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
  const setupActive = Boolean(vmSetupProgress?.active)
  const setupFailed = vmSetupProgress?.step === 'failed'
  const reason = resolveShieldBlockedReason(snapshot)
  if (!reason && !setupActive && !setupFailed) {
    return null
  }

  const busy = probing || saving || autoConfiguring || launchingVm || setupActive
  const installedApp = snapshot.vmRuntime?.installedAppName
  const vmAlreadyRunning = snapshot.vmRuntime?.state === 'running'
  const launchLabel = vmAlreadyRunning
    ? t('components.native-chat.composer.shield.finishVmSetup', 'Finish Isolation Setup')
    : installedApp === 'OrbStack'
      ? t('components.native-chat.composer.shield.launchOrbStack', 'Start OrbStack & Set Up')
      : installedApp === 'Docker'
        ? t('components.native-chat.composer.shield.launchDocker', 'Start Docker & Set Up')
        : t('components.native-chat.composer.shield.launchVmGeneric', 'Start & Set Up')

  const effectiveReason: BlockedReason = reason ?? 'vm-not-running'

  return (
    <section
      data-testid="shield-blocked-reason-card"
      data-reason={effectiveReason}
      className="space-y-2 rounded-lg border border-destructive/30 bg-destructive/8 p-2.5"
    >
      <div className="flex items-start gap-1.5 text-2xs text-destructive">
        <AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
        <p data-testid="shield-blocked-reason-text" className="font-medium leading-snug">
          {effectiveReason === 'missing-proxy' &&
            t(
              'components.native-chat.composer.shield.reasonMissingProxy',
              'No proxy route configured yet. Direct connections are paused.'
            )}
          {effectiveReason === 'vm-not-running' &&
            (vmAlreadyRunning
              ? t(
                  'components.native-chat.composer.shield.reasonVmNeedsInit',
                  'Virtual environment is running. Finish one-click setup to enable full isolation.'
                )
              : t(
                  'components.native-chat.composer.shield.reasonVmNotRunning',
                  'Local virtual environment is not running. Full isolation is paused.'
                ))}
          {effectiveReason === 'proxy-disconnected' &&
            t(
              'components.native-chat.composer.shield.reasonProxyDisconnected',
              'Proxy disconnected. Sending is paused to prevent leaking your real IP.'
            )}
          {effectiveReason === 'exit-drift' &&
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

      {effectiveReason === 'missing-proxy' && (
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

      {effectiveReason === 'vm-not-running' && (
        <div className="space-y-2">
          {setupActive && vmSetupProgress && (
            <div
              data-testid="shield-vm-setup-progress"
              className="space-y-1.5 rounded-md border border-border/70 bg-background/80 p-2"
            >
              <div className="flex items-center justify-between gap-2 text-2xs font-medium text-foreground">
                <span className="flex items-center gap-1.5">
                  <Loader2 className="size-3 animate-spin text-primary" aria-hidden />
                  <span>
                    {vmSetupProgress.stepIndex}/{vmSetupProgress.totalSteps}{' '}
                    {vmSetupProgress.message}
                  </span>
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-primary transition-all duration-300 ease-out"
                  style={{
                    width: `${Math.round((vmSetupProgress.stepIndex / vmSetupProgress.totalSteps) * 100)}%`
                  }}
                />
              </div>
            </div>
          )}

          {setupFailed && vmSetupProgress?.error && (
            <p
              data-testid="shield-vm-setup-error"
              className="rounded bg-destructive/12 px-2 py-1.5 text-2xs text-destructive"
            >
              {vmSetupProgress.error}
            </p>
          )}

          {!setupActive && (
            <div className="flex flex-wrap items-center gap-1.5">
              {installedApp || vmAlreadyRunning || setupFailed ? (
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
                  ) : setupFailed ? (
                    <RefreshCw className="size-3" aria-hidden />
                  ) : (
                    <Play className="size-3" aria-hidden />
                  )}
                  {setupFailed
                    ? t('components.native-chat.composer.shield.retryVmSetup', 'Retry setup')
                    : launchLabel}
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
        </div>
      )}

      {effectiveReason === 'proxy-disconnected' && (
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

      {effectiveReason === 'exit-drift' && (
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
