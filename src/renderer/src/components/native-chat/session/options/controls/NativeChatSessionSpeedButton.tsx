import { ChevronDown, Zap } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Toggle, toggleVariants } from '@/components/ui/toggle'
import { cn } from '@/lib/class-names'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import type {
  SessionOptionDescriptor,
  SessionOptionValue
} from '../../../../../../../shared/native-chat/input/native-chat-session-options'
import {
  nativeChatSessionChoiceLabel,
  nativeChatSessionOptionDisabledReason
} from '../../../../../../../shared/native-chat/input/session-options/native-chat-session-option-labels'
import {
  loneFastTier,
  nativeChatFastModeState,
  speedButtonTiers
} from '../../../../../../../shared/native-chat/input/session-options/native-chat-session-speed-tiers'
import { sayNativeChatSessionOptionTranslated as say } from './native-chat-session-option-labels-text'

export function isNativeChatSpeedOption(descriptor: SessionOptionDescriptor): boolean {
  return (
    (descriptor.id === 'fastMode' && descriptor.kind.type === 'boolean') ||
    (!descriptor.action && speedButtonTiers(descriptor) !== null)
  )
}

export function NativeChatSessionSpeedButton(props: {
  descriptor?: SessionOptionDescriptor
  gone?: boolean
  presentation?: 'chip' | 'rail' | 'footer'
  disabled: boolean
  onSet: (value: SessionOptionValue) => void
  onAction?: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const { descriptor, gone = false, disabled, onSet, onAction } = props
  const rail = props.presentation === 'rail'
  const footer = props.presentation === 'footer'
  const iconOnly = rail || footer
  const speed = descriptor ? speedButtonTiers(descriptor) : null
  const only = speed ? loneFastTier(speed.tiers) : undefined
  const current = gone ? undefined : descriptor?.kind.currentValue
  const picked = speed?.tiers.find((choice) => choice.value === current)
  const shown = picked ?? (current === speed?.standard.value ? speed?.standard : undefined)
  const nameOf = (choice: NonNullable<typeof shown>) =>
    nativeChatSessionChoiceLabel(choice, say, 'serviceTier')
  const label = speed && !only ? say('speed') : say('fast')
  const reason = descriptor
    ? nativeChatSessionOptionDisabledReason(descriptor.disabledReason, say)
    : t('modelRoute.noFast', 'This model has no adjustable fast mode')
  const off = disabled || !descriptor?.settable || gone
  const variant = rail ? 'rail' : footer ? 'bare' : 'chip'
  const size = rail ? 'icon' : footer ? 'icon-compact' : 'xs'
  const fastActive = !gone && nativeChatFastModeState(descriptor) === true
  const icon = (
    <Zap
      aria-hidden
      className={cn(
        rail ? 'size-5' : footer ? 'size-4' : 'size-3',
        footer && fastActive && 'text-agent-working'
      )}
      fill={fastActive ? 'currentColor' : 'none'}
    />
  )
  let control: React.ReactNode
  if (!descriptor || descriptor.action) {
    control = (
      <Button
        variant={rail ? 'model-rail' : 'ghost'}
        size={rail ? 'icon-lg' : footer ? 'icon-xs' : 'xs'}
        aria-label={label}
        disabled={off || !onAction}
        onClick={onAction}
      >
        {icon}
        {!iconOnly ? label : null}
      </Button>
    )
  } else if (descriptor.kind.type === 'boolean' || only) {
    control = (
      <Toggle
        variant={variant}
        size={size}
        aria-label={label}
        pressed={fastActive}
        disabled={off}
        onPressedChange={(pressed) =>
          onSet(only && speed ? (pressed ? only.value : speed.standard.value) : pressed)
        }
      >
        {icon}
        {!iconOnly ? label : null}
      </Toggle>
    )
  } else if (speed) {
    control = (
      <DropdownMenu>
        <DropdownMenuTrigger asChild disabled={off}>
          <button
            type="button"
            aria-label={shown ? `${label}: ${nameOf(shown)}` : label}
            // A menu trigger's data-state names open, not on, so pressed rides on data-pressed.
            data-pressed={fastActive}
            className={toggleVariants({ variant, size })}
          >
            {iconOnly || fastActive ? icon : null}
            {!iconOnly ? (
              <>
                {shown ? nameOf(shown) : label}
                <ChevronDown className="size-3 opacity-70" />
              </>
            ) : null}
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" collisionPadding={8} className="min-w-56">
          <DropdownMenuRadioGroup
            aria-label={label}
            value={shown?.value ?? ''}
            onValueChange={onSet}
          >
            {[speed.standard, ...speed.tiers].map((choice) => (
              <DropdownMenuRadioItem key={choice.value} value={choice.value}>
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span>{nameOf(choice)}</span>
                  {choice.description ? (
                    <span className="text-xs text-muted-foreground">{choice.description}</span>
                  ) : null}
                </span>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    )
  }
  return iconOnly ? (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="inline-flex">{control}</span>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={4}>
        {off && reason ? reason : shown ? `${label}: ${nameOf(shown)}` : label}
      </TooltipContent>
    </Tooltip>
  ) : (
    <>{control}</>
  )
}
