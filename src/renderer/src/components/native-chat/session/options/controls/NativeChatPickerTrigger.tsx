import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { ChevronDown, Zap } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { resolveEffortTier } from '@/components/ui/effort-tier'
import { PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'

type MarqueeStyle = CSSProperties & {
  '--marquee-shift'?: string
  '--marquee-duration'?: string
}

function AutoMarqueeText({
  text,
  slot,
  className,
  effortTier
}: {
  text: string
  slot: 'source' | 'effort' | 'detail'
  className?: string
  effortTier?: string
}): React.JSX.Element {
  const boxRef = useRef<HTMLSpanElement>(null)
  const trackRef = useRef<HTMLSpanElement>(null)
  const [shift, setShift] = useState(0)

  useLayoutEffect(() => {
    const box = boxRef.current
    const track = trackRef.current
    if (!box || !track) {
      return
    }
    const measure = () => {
      const overflow = Math.ceil(track.scrollWidth - box.clientWidth)
      setShift(overflow > 2 ? overflow + 4 : 0)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(box)
    observer.observe(track)
    return () => observer.disconnect()
  }, [text])

  const style: MarqueeStyle | undefined =
    shift > 0
      ? {
          '--marquee-shift': `${shift}px`,
          '--marquee-duration': `${Math.max(4.2, Math.min(10, 2.8 + shift / 20)).toFixed(2)}s`
        }
      : undefined

  return (
    <span
      ref={boxRef}
      data-model-trigger-marquee=""
      data-model-trigger-source={slot === 'source' ? '' : undefined}
      data-model-trigger-effort={slot === 'effort' ? '' : undefined}
      data-effort-tier={slot === 'effort' ? effortTier : undefined}
      data-overflow={shift > 0 ? 'true' : undefined}
      className={className}
      style={style}
    >
      <span ref={trackRef} data-model-trigger-marquee-track="">
        {text}
      </span>
    </span>
  )
}

export function nativeChatPickerAccessibleName(title: string, value: string, t: Translate): string {
  return value === title
    ? title
    : t('components.native-chat.composer.pillAccessibleName', '{{value0}} {{value1}}', {
        value0: title,
        value1: value
      })
}

export function preventModelSearchEscape(event: Event): void {
  if (
    event.target instanceof HTMLInputElement &&
    event.target.matches('[cmdk-input]') &&
    event.target.value
  ) {
    event.preventDefault()
  }
}

export function focusNativeChatPicker(event: Event, optionId: string | null): void {
  const content = event.currentTarget
  if (!(content instanceof HTMLElement)) {
    return
  }
  const control = optionId
    ? content.querySelector<HTMLElement>(
        `[data-option-id="${CSS.escape(optionId)}"] [role="slider"]:not([data-disabled]), [data-option-id="${CSS.escape(optionId)}"] button:not(:disabled)`
      )
    : content.querySelector<HTMLElement>('[role="combobox"]')
  if (control) {
    event.preventDefault()
    control.focus()
  }
}

export function NativeChatPickerTrigger({
  triggerRef,
  ...props
}: {
  icon: React.ReactNode
  label: string
  model?: {
    picked: boolean
    detail: string
    sourceLabel?: string
    effortLabel?: string
    meter?: { choices: readonly { value: string }[]; currentValue?: string }
    fast?: boolean
  }
  accessibleName: string
  tooltipLabel: string
  disabled: boolean
  disabledReason: string | null
  dispatched: boolean
  triggerRef: React.Ref<HTMLButtonElement>
  onOpen: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const { model } = props
  const meterIndex = model?.meter
    ? model.meter.choices.findIndex((choice) => choice.value === model.meter?.currentValue)
    : -1
  const effortTier = model?.meter
    ? resolveEffortTier(model.meter.currentValue, meterIndex, model.meter.choices.length)
    : undefined
  const chevron = (
    <ChevronDown
      aria-hidden
      data-model-trigger-chevron={model ? '' : undefined}
      strokeWidth={model ? 1.75 : 2}
      className={cn(
        'shrink-0 transition-transform group-aria-expanded/model-trigger:rotate-180 motion-reduce:transition-none',
        model ? 'size-3.5 self-center' : 'size-2.5'
      )}
    />
  )
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <PopoverTrigger asChild>
          <Button
            ref={triggerRef}
            type="button"
            variant={model ? 'model-picker' : 'chat-tool-inset'}
            size={model ? 'model-picker' : 'composer-picker'}
            data-model-picked={model?.picked}
            aria-label={props.accessibleName}
            aria-disabled={props.disabled || undefined}
            className={cn('group/model-trigger min-w-0 max-w-full shrink', !model && 'max-w-40')}
            onClick={(event) => {
              if (props.disabled) {
                event.preventDefault()
              }
            }}
            onKeyDown={(event) => {
              if (props.disabled) {
                if (event.key === 'Enter' || event.key === ' ' || event.key === 'ArrowDown') {
                  event.preventDefault()
                }
                return
              }
              if (event.key === 'ArrowDown') {
                event.preventDefault()
                props.onOpen()
              }
            }}
          >
            {model ? (
              <>
                {props.icon}
                <span
                  data-model-trigger-body=""
                  className="flex w-full min-w-0 max-w-full flex-col gap-0 overflow-hidden"
                >
                  <span className="flex w-full min-w-0 max-w-full items-center gap-1">
                    <span
                      data-model-trigger-name=""
                      translate="no"
                      className="block min-w-0 max-w-full"
                    >
                      {props.label}
                    </span>
                    {model.effortLabel ? (
                      <AutoMarqueeText
                        text={model.effortLabel}
                        slot="effort"
                        effortTier={effortTier}
                        className="shrink-0 whitespace-nowrap font-normal"
                      />
                    ) : null}
                    {model.fast ? (
                      <Zap
                        aria-hidden
                        data-model-trigger-fast="on"
                        className="size-3 shrink-0 self-center text-amber-500"
                        strokeWidth={2.25}
                      />
                    ) : null}
                  </span>
                  {model.sourceLabel ? (
                    <span data-model-trigger-provider="" className="flex w-full min-w-0">
                      <AutoMarqueeText text={model.sourceLabel} slot="source" />
                    </span>
                  ) : null}
                </span>
                {chevron}
                {model.detail ? (
                  <span data-model-trigger-detail="" className="sr-only">
                    {model.detail}
                  </span>
                ) : null}
              </>
            ) : (
              <>
                <span data-composer-label="" className="flex min-w-0 items-center gap-1">
                  {props.icon}
                  <span className="min-w-0 truncate">{props.label}</span>
                  {chevron}
                </span>
                <span data-composer-compact-icon="" className="hidden shrink-0">
                  {props.icon}
                </span>
              </>
            )}
          </Button>
        </PopoverTrigger>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={4}>
        <div className="space-y-0.5">
          <div className="max-w-64 wrap-anywhere whitespace-normal">{props.tooltipLabel}</div>
          {props.disabledReason ? <div>{props.disabledReason}</div> : null}
          {props.dispatched ? (
            <div>
              {t(
                'components.native-chat.composer.sentNotConfirmed',
                'Sent to the agent — not confirmed'
              )}
            </div>
          ) : null}
        </div>
      </TooltipContent>
    </Tooltip>
  )
}
