import { useState } from 'react'
import { Shield, ShieldAlert, ShieldCheck, ShieldOff } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { TavroShieldPopover } from './TavroShieldPopover'
import type { ShieldChipTone, ShieldEngineId } from './shield-panel-types'
import { resolveShieldEngine } from './shield-panel-view-model'
import { useTavroShieldPanel } from './use-tavro-shield-panel'

type TavroShieldChipProps = {
  agent?: string
}

function chipLabel(tone: ShieldChipTone, t: ReturnType<typeof useTranslate>): string {
  switch (tone) {
    case 'protected':
      return t('components.native-chat.composer.shield.chipProtected', 'Protected')
    case 'stale':
      return t('components.native-chat.composer.shield.chipStale', 'Check needed')
    case 'blocked':
      return t('components.native-chat.composer.shield.chipBlocked', 'Blocked')
    case 'off':
      return t('components.native-chat.composer.shield.chipOff', 'Off')
  }
}

export function TavroShieldChip({ agent }: TavroShieldChipProps): React.JSX.Element | null {
  const engine = resolveShieldEngine(agent)
  if (!engine) {
    return null
  }
  return <TavroShieldChipInner engine={engine} />
}

function TavroShieldChipInner({ engine }: { engine: ShieldEngineId }): React.JSX.Element {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const panel = useTavroShieldPanel(engine, open)
  const { chipTone } = panel

  const Icon =
    chipTone === 'blocked'
      ? ShieldAlert
      : chipTone === 'protected'
        ? ShieldCheck
        : chipTone === 'off'
          ? ShieldOff
          : Shield

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          size="xs"
          variant={chipTone === 'blocked' ? 'ghost-destructive' : 'ghost-muted'}
          data-testid="tavro-shield-chip"
          data-shield-tone={chipTone}
          data-shield-engine={engine}
          aria-label={t('components.native-chat.composer.shield.chipAria', 'Tavro Shield')}
          className={cn(
            'h-6 gap-1 rounded-md px-1.5 text-2xs font-medium transition-colors duration-150',
            chipTone === 'protected' &&
              'text-status-success hover:bg-status-success-background hover:text-status-success',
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
            <span>{chipLabel(chipTone, t)}</span>
          </span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" side="top" sideOffset={8} className="w-auto p-3 shadow-lg">
        <TavroShieldPopover panel={panel} />
      </PopoverContent>
    </Popover>
  )
}
