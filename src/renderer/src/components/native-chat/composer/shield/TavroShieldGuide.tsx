import { ArrowRight, Check, Mountain, ShieldCheck, ShieldOff, Waves, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { ShieldVmMemoryReclaimControls } from './ShieldVmMemoryReclaimControls'
import { ShieldVmSetupCallout } from './ShieldVmSetupCallout'
import type { ShieldChipTone, ShieldTier } from './shield-panel-types'
import { shouldAutoStartVmSetup } from './shield-vm-setup-card-model'
import type { UseTavroShieldPanelResult } from './use-tavro-shield-panel'

type TavroShieldGuideProps = {
  panel: UseTavroShieldPanelResult
  onOpenNetworkPanel: () => void
  onClose: () => void
  /** This chat is the agent steward's home, so it stays on this computer while projects stay isolated. */
  hostBot?: boolean
}

type TierCard = {
  id: ShieldTier
  icon: typeof ShieldCheck
  title: string
  description: string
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
  if (tier === 'container') {
    return {
      label: t(
        'components.native-chat.composer.shield.guideStatusIsolated',
        'Full isolation is on'
      ),
      tone: 'safe'
    }
  }
  return {
    label: t('components.native-chat.composer.shield.guideStatusStandard', 'Watching traffic'),
    tone: 'safe'
  }
}

export function TavroShieldGuide({
  panel,
  onOpenNetworkPanel,
  onClose,
  hostBot = false
}: TavroShieldGuideProps): React.JSX.Element {
  const t = useTranslate()
  const { snapshot, chipTone, saving, launchingVm, vmSetupProgress, actionNotice } = panel
  const summary = statusSummary(chipTone, snapshot.settings.tier, t)
  const exit = snapshot.exit
  const exitSummary = exit
    ? `${exit.ip} · ${exit.region ? `${exit.country} · ${exit.region}` : exit.country}`
    : t('components.native-chat.composer.shield.guideExitPending', 'Checking exit…')

  const tiers: readonly TierCard[] = [
    {
      id: 'off',
      icon: ShieldOff,
      title: t('components.native-chat.composer.shield.guideOffTitle', 'Turn off protection'),
      description: t(
        'components.native-chat.composer.shield.guideOffDesc',
        'Run directly on this computer with default permissions.'
      )
    },
    {
      id: 'standard',
      icon: Waves,
      title: t('components.native-chat.composer.shield.guideStandardTitle', 'Transparent watch'),
      description: t(
        'components.native-chat.composer.shield.guideStandardDesc',
        "Doesn't block chats; shows where each connection goes."
      )
    },
    {
      id: 'container',
      icon: Mountain,
      title: t('components.native-chat.composer.shield.guideContainerTitle', 'Full isolation'),
      description: t(
        'components.native-chat.composer.shield.guideContainerDesc',
        'Runs in a separate environment; host files are hidden.'
      )
    }
  ]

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
                <ShieldOff className="size-4 shrink-0 text-status-warning" aria-hidden />
              ) : (
                <ShieldCheck
                  className={cn(
                    'size-4 shrink-0',
                    summary.tone === 'safe' ? 'text-status-success' : 'text-muted-foreground'
                  )}
                  aria-hidden
                />
              )}
              <span className="font-semibold tracking-tight">
                {t('components.native-chat.composer.shield.guideTitle', 'Network & isolation')}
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
            {hostBot && snapshot.settings.tier === 'container' && (
              <p
                data-testid="shield-guide-host-bot"
                className="text-2xs leading-snug text-muted-foreground"
              >
                {t(
                  'components.native-chat.composer.shield.guideHostBot',
                  'The agent steward stays on this computer so it can coordinate work. Project workspaces stay fully isolated.'
                )}
              </p>
            )}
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

      <div
        className="grid gap-1.5"
        role="radiogroup"
        aria-label={t(
          'components.native-chat.composer.shield.guideModeGroup',
          'Choose how chats run'
        )}
      >
        {tiers.map((tier) => {
          const active = snapshot.settings.tier === tier.id
          const Icon = tier.icon
          return (
            <button
              key={tier.id}
              type="button"
              role="radio"
              aria-checked={active}
              disabled={saving}
              data-testid={`shield-guide-mode-${tier.id}`}
              onClick={() => {
                if (active) {
                  return
                }
                const autoStart =
                  tier.id === 'container' &&
                  shouldAutoStartVmSetup(snapshot.vmRuntime, vmSetupProgress)
                void panel.updateSettings({ tier: tier.id }).then((savedContainer) => {
                  if (savedContainer && autoStart && !panel.vmSetupProgress?.active) {
                    void panel.setupVmIsolation()
                  }
                })
              }}
              className={cn(
                'flex cursor-pointer items-start gap-2.5 rounded-lg border px-2.5 py-2 text-left transition-colors disabled:opacity-60',
                active
                  ? 'border-primary/50 bg-primary/8'
                  : 'border-border/70 bg-background/60 hover:border-border hover:bg-muted/50'
              )}
            >
              <span
                className={cn(
                  'mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-md',
                  active ? 'bg-primary/15 text-primary' : 'bg-muted text-muted-foreground'
                )}
              >
                <Icon className="size-4" aria-hidden />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5">
                  <span className="text-xs font-medium text-foreground">{tier.title}</span>
                  {tier.id === 'standard' && (
                    <span className="rounded bg-status-success-background px-1 py-px text-3xs font-medium text-status-success">
                      {t('components.native-chat.composer.shield.guideRecommended', 'Recommended')}
                    </span>
                  )}
                </span>
                <span className="block text-2xs leading-snug text-muted-foreground">
                  {tier.description}
                </span>
              </span>
              {active && <Check className="mt-1 size-3.5 shrink-0 text-primary" aria-hidden />}
            </button>
          )
        })}
      </div>

      <ShieldVmMemoryReclaimControls
        idPrefix="shield-guide"
        autoStop={snapshot.settings.autoStopVmOnClose !== false}
        reclaim={snapshot.vmMemoryReclaim}
        disabled={saving}
        onToggle={(enabled) => void panel.updateSettings({ autoStopVmOnClose: enabled })}
        onReclaimNow={() => void panel.reclaimVmMemory?.()}
      />

      {snapshot.settings.tier === 'container' && !snapshot.vmRuntime?.available && (
        <ShieldVmSetupCallout
          runtime={snapshot.vmRuntime}
          progress={vmSetupProgress}
          actionNotice={actionNotice}
          disabled={saving || launchingVm}
          onSetup={() => void panel.setupVmIsolation()}
          onLaunch={() => void panel.launchVmApp()}
          onDownload={() => void panel.openOrbStackDownload()}
          onRedetect={() => void panel.probeHealth()}
          testId="shield-guide-vm"
        />
      )}

      {snapshot.settings.tier === 'container' &&
        snapshot.vmRuntime?.available &&
        vmSetupProgress?.active && (
          <p
            data-testid="shield-guide-vm-progress"
            className="rounded-md bg-primary/8 px-2.5 py-1.5 text-2xs text-primary"
          >
            {vmSetupProgress.stepIndex}/{vmSetupProgress.totalSteps} {vmSetupProgress.message}
          </p>
        )}

      <div className="flex items-center gap-1.5">
        {snapshot.settings.tier !== 'off' && (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={saving}
            data-testid="shield-guide-disable-btn"
            onClick={() => void panel.updateSettings({ tier: 'off' })}
            className="h-8 shrink-0 px-2.5 text-2xs text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            {t('components.native-chat.composer.shield.guideTurnOffBtn', 'Turn off')}
          </Button>
        )}
        <Button
          type="button"
          variant="outline"
          size="xs"
          data-testid="shield-guide-open-network"
          onPointerDown={(event) => event.stopPropagation()}
          onClick={onOpenNetworkPanel}
          className="h-8 flex-1 justify-between gap-2 px-2.5 text-2xs"
        >
          <span className="truncate">
            {t(
              'components.native-chat.composer.shield.guideOpenNetwork',
              'View live traffic & connections'
            )}
          </span>
          <ArrowRight className="size-3.5 shrink-0" aria-hidden />
        </Button>
      </div>
    </div>
  )
}
