import { useRef, useState } from 'react'
import { Shield, ShieldAlert, ShieldCheck, ShieldOff } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { useBotForWorkspace, useBotGroupForWorkspace } from '@/components/bots/bot-workspace'
import { useAppStore } from '@/store/index'
import type { ShieldChipTone, ShieldEngineId, ShieldTier } from './shield-panel-types'
import { resolveShieldEngine } from './shield-panel-view-model'
import { TavroShieldGuide } from './TavroShieldGuide'
import { useTavroShieldPanel } from './use-tavro-shield-panel'

type TavroShieldChipProps = {
  agent?: string
  /** Optional external panel state so a parent can share one snapshot with the chip. */
  panel?: ReturnType<typeof useTavroShieldPanel>
}

function chipLabel(
  tone: ShieldChipTone,
  tier: ShieldTier,
  t: ReturnType<typeof useTranslate>
): string {
  switch (tone) {
    case 'protected':
      return tier === 'container'
        ? t('components.native-chat.composer.shield.chipProtected', 'Protected')
        : t('components.native-chat.composer.shield.chipWatching', 'Watching')
    case 'stale':
      return t('components.native-chat.composer.shield.chipStale', 'Check needed')
    case 'blocked':
      return t('components.native-chat.composer.shield.chipBlocked', 'Blocked')
    case 'off':
      return t('components.native-chat.composer.shield.chipOff', 'Off')
  }
}

export function TavroShieldChip({
  agent,
  panel: externalPanel
}: TavroShieldChipProps): React.JSX.Element | null {
  const engine = resolveShieldEngine(agent)
  if (!engine) {
    return null
  }
  return <TavroShieldChipInner engine={engine} externalPanel={externalPanel} />
}

function TavroShieldChipInner({
  engine,
  externalPanel
}: {
  engine: ShieldEngineId
  externalPanel?: ReturnType<typeof useTavroShieldPanel>
}): React.JSX.Element {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const chipRef = useRef<HTMLButtonElement>(null)
  const setRightSidebarTab = useAppStore((state) => state.setRightSidebarTab)
  const setRightSidebarOpen = useAppStore((state) => state.setRightSidebarOpen)
  const workspaceId = useAppStore((state) => state.activeWorkspaceKey ?? state.activeWorktreeId)
  const hostBotWorkspace = useBotForWorkspace(workspaceId)
  const hostBotGroup = useBotGroupForWorkspace(workspaceId)
  const hostBot = hostBotWorkspace !== null || hostBotGroup !== null
  const internalPanel = useTavroShieldPanel(engine, open)
  const panel = externalPanel ?? internalPanel
  const { chipTone, snapshot } = panel
  const tier = snapshot.settings.tier
  const isFullIsolationProtected = chipTone === 'protected' && tier === 'container'
  const openNetworkPanel = (): void => {
    setOpen(false)
    setRightSidebarTab('network')
    setRightSidebarOpen(true)
  }

  const Icon =
    chipTone === 'blocked'
      ? ShieldAlert
      : isFullIsolationProtected
        ? ShieldCheck
        : chipTone === 'off'
          ? ShieldOff
          : Shield

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          ref={chipRef}
          type="button"
          size="xs"
          variant={chipTone === 'blocked' ? 'ghost-destructive' : 'ghost-muted'}
          data-testid="tavro-shield-chip"
          data-shield-tone={chipTone}
          data-shield-tier={tier}
          data-shield-engine={engine}
          aria-label={t('components.native-chat.composer.shield.chipAria', 'Tavro Shield')}
          aria-expanded={open}
          aria-haspopup="dialog"
          className={cn(
            'h-6 gap-1 rounded-md px-1.5 text-2xs font-medium transition-colors duration-150',
            isFullIsolationProtected &&
              'text-status-success hover:bg-status-success-background hover:text-status-success',
            chipTone === 'protected' &&
              !isFullIsolationProtected &&
              'text-muted-foreground hover:bg-accent hover:text-chat-foreground',
            chipTone === 'stale' &&
              'text-chat-foreground-faint hover:bg-accent hover:text-chat-foreground',
            chipTone === 'off' &&
              'text-muted-foreground/75 hover:bg-accent hover:text-chat-foreground'
          )}
        >
          <span className="relative inline-flex items-center gap-1">
            <Icon className="size-3.5 shrink-0" aria-hidden />
            {chipTone === 'stale' && (
              <span
                aria-hidden
                data-testid="tavro-shield-stale-dot"
                className="size-1.5 rounded-full bg-status-warning"
              />
            )}
            <span>{chipLabel(chipTone, tier, t)}</span>
          </span>
        </Button>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="start"
        sideOffset={8}
        collisionPadding={8}
        role="dialog"
        aria-label={t('components.native-chat.composer.shield.guideTitle', 'Network & isolation')}
        className="w-[340px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-border bg-popover p-0 text-popover-foreground shadow-floating"
        onOpenAutoFocus={(event) => event.preventDefault()}
        onPointerDownOutside={(event) => {
          if (event.target instanceof Node && chipRef.current?.contains(event.target)) {
            event.preventDefault()
          }
        }}
      >
        <TavroShieldGuide
          panel={panel}
          hostBot={hostBot}
          onOpenNetworkPanel={openNetworkPanel}
          onClose={() => setOpen(false)}
        />
      </PopoverContent>
    </Popover>
  )
}
