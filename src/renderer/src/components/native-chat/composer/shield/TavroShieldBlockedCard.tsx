import { AlertCircle, RefreshCw, ShieldCheck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import type { ShieldSnapshot } from './shield-panel-types'

type BlockedReason = 'proxy-disconnected' | 'exit-drift'

type TavroShieldBlockedCardProps = {
  snapshot: ShieldSnapshot
  probing: boolean
  saving: boolean
  actionNotice: string | null
  onProbeHealth: () => Promise<void>
  onTrustNewExit: () => Promise<void>
}

export function resolveShieldBlockedReason(snapshot: ShieldSnapshot): BlockedReason | null {
  if (snapshot.settings.tier === 'off') {
    return null
  }
  if (snapshot.nodes.length > 0 && !snapshot.proxyConnected) {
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
  actionNotice,
  onProbeHealth,
  onTrustNewExit
}: TavroShieldBlockedCardProps): React.JSX.Element | null {
  const t = useTranslate()
  const reason = resolveShieldBlockedReason(snapshot)
  if (!reason) {
    return null
  }

  const busy = probing || saving

  return (
    <section
      data-testid="shield-blocked-reason-card"
      data-reason={reason}
      className="space-y-2 rounded-lg border border-destructive/30 bg-destructive/8 p-2.5"
    >
      <div className="flex items-start gap-1.5 text-2xs text-destructive">
        <AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
        <p data-testid="shield-blocked-reason-text" className="font-medium leading-snug">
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

      {reason === 'proxy-disconnected' && (
        <div className="flex flex-wrap items-center gap-2">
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
        </div>
      )}

      {reason === 'exit-drift' && (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="xs"
            disabled={busy}
            data-testid="shield-blocked-trust-exit-btn"
            onClick={() => void onTrustNewExit()}
            className="h-7 gap-1 px-2.5 text-2xs"
          >
            <ShieldCheck className="size-3" aria-hidden />
            {t('components.native-chat.composer.shield.trustNewExit', 'Trust new exit')}
          </Button>
        </div>
      )}
    </section>
  )
}
