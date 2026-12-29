import { ArrowRight, ShieldAlert, ShieldCheck, ShieldOff, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import type { ShieldChipTone, ShieldTier } from './shield-panel-types'
import type { UseTavroShieldPanelResult } from './use-tavro-shield-panel'

type TavroShieldGuideProps = {
  panel: UseTavroShieldPanelResult
  onOpenNetworkPanel: () => void
  onClose: () => void
}

function statusSummary(
  tone: ShieldChipTone,
  tier: ShieldTier,
  t: ReturnType<typeof useTranslate>
): { label: string; tone: 'safe' | 'warn' | 'muted' } {
  if (tier === 'off') {
    return {
      label: t('components.native-chat.composer.shield.guideStatusOff', 'Protection off'),
      tone: 'muted'
    }
  }
  if (tone === 'blocked') {
    return {
      label: t(
        'components.native-chat.composer.shield.guideStatusBlocked',
        'Sending paused · action needed'
      ),
      tone: 'warn'
    }
  }
  return {
    label: t('components.native-chat.composer.shield.guideStatusProtected', 'Protected'),
    tone: 'safe'
  }
}

export function TavroShieldGuide({
  panel,
  onOpenNetworkPanel,
  onClose
}: TavroShieldGuideProps): React.JSX.Element {
  const t = useTranslate()
  const { snapshot, chipTone, saving, actionNotice } = panel
  const isProtected = snapshot.settings.tier !== 'off'
  const summary = statusSummary(chipTone, snapshot.settings.tier, t)
  const exit = snapshot.exit
  const exitSummary = exit
    ? `${exit.ip} · ${exit.region ? `${exit.country} · ${exit.region}` : exit.country}`
    : isProtected && snapshot.nodes.length === 0
      ? t(
          'components.native-chat.composer.shield.guideLocalActive',
          'Local privacy protection active'
        )
      : t('components.native-chat.composer.shield.guideExitPending', 'Checking exit…')

  return (
    <div
      data-testid="tavro-shield-guide"
      className="w-[340px] max-w-[calc(100vw-2rem)] space-y-3 p-3.5 text-xs text-foreground"
    >
      <header className="space-y-1">
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <div className="flex flex-wrap items-center gap-1.5">
              {summary.tone === 'warn' ? (
                <ShieldAlert className="size-4 shrink-0 text-status-warning" aria-hidden />
              ) : summary.tone === 'safe' ? (
                <ShieldCheck className="size-4 shrink-0 text-status-success" aria-hidden />
              ) : (
                <ShieldOff className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              )}
              <span className="font-semibold tracking-tight">
                {t(
                  'components.native-chat.composer.shield.guideTitle',
                  'Privacy & network protection'
                )}
              </span>
              <span
                data-testid="shield-guide-status"
                className={cn(
                  'shrink-0 rounded-full px-2 py-0.5 text-2xs font-medium',
                  summary.tone === 'safe' && 'bg-status-success-background text-status-success',
                  summary.tone === 'warn' &&
                    'bg-status-warning-background text-status-warning-text',
                  summary.tone === 'muted' && 'bg-muted text-muted-foreground'
                )}
              >
                {summary.label}
              </span>
            </div>
            <p data-testid="shield-guide-exit" className="truncate text-2xs text-muted-foreground">
              {exitSummary}
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            data-testid="shield-guide-close-btn"
            aria-label={t('common.close', 'Close')}
            title={t('common.close', 'Close')}
            onClick={onClose}
            className="-mt-1 -mr-1 size-7 shrink-0 text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <X className="size-3.5" aria-hidden />
          </Button>
        </div>
      </header>

      <p
        data-testid="shield-guide-description"
        className="rounded-lg bg-muted/40 px-2.5 py-2 text-2xs leading-relaxed text-muted-foreground"
      >
        {isProtected
          ? t(
              'components.native-chat.composer.shield.guideDefaultOnDesc',
              'On by default: hides personal files and private keys, and guards exit stability once a proxy is configured.'
            )
          : t(
              'components.native-chat.composer.shield.guideOffDesc',
              'Protection is off. Chats run directly with default system permissions.'
            )}
      </p>

      <label className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-border/70 bg-background/60 px-2.5 py-2">
        <span className="text-2xs font-medium text-foreground">
          {t('components.native-chat.composer.shield.guideToggleLabel', 'Enable protection')}
        </span>
        <Switch
          size="compact"
          checked={isProtected}
          disabled={saving}
          data-testid="shield-guide-toggle"
          aria-label={t(
            'components.native-chat.composer.shield.guideToggleLabel',
            'Enable protection'
          )}
          onCheckedChange={(checked) =>
            void panel.updateSettings({ tier: checked ? 'standard' : 'off' })
          }
        />
      </label>

      {actionNotice && (
        <p
          data-testid="shield-guide-notice"
          className="rounded-md bg-muted/60 px-2.5 py-1.5 text-2xs text-muted-foreground"
        >
          {actionNotice}
        </p>
      )}

      <footer className="border-t border-border/70 pt-2">
        <Button
          type="button"
          variant="ghost"
          size="xs"
          data-testid="shield-guide-open-network-btn"
          onClick={onOpenNetworkPanel}
          className="h-7 w-full justify-between px-2 text-2xs font-medium text-muted-foreground hover:text-foreground"
        >
          <span>
            {t(
              'components.native-chat.composer.shield.guideOpenNetwork',
              'View live traffic & connections'
            )}
          </span>
          <ArrowRight className="size-3.5" aria-hidden />
        </Button>
      </footer>
    </div>
  )
}
