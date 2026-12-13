import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { ChevronDown, Zap } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { resolveEffortTier } from '@/components/ui/effort-tier'
import { ModelPickerEffortMeter } from '@/components/ui/model-picker-thinking'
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
      strokeWidth={model ? 2.75 : 2}
      className={cn(
        'transition-transform group-aria-expanded/model-trigger:rotate-180 motion-reduce:transition-none',
        model ? 'size-3.5' : 'size-2.5'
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
            className={cn(
              'group/model-trigger min-w-0 max-w-full shrink',
              model ? 'h-auto min-h-9' : 'max-w-40'
            )}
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
                  className="ms-1.5 me-1.5 flex min-w-0 -translate-y-px flex-col"
                >
                  <span data-model-trigger-name="" translate="no">
                    {props.label}
                  </span>
                  {(model.sourceLabel || model.effortLabel || model.detail) && (
                    <span
                      data-model-trigger-detail=""
                      className="flex w-full min-w-0 items-center gap-0.5"
                    >
                      {model.sourceLabel || model.effortLabel ? (
                        <>
                          {model.sourceLabel ? (
                            <AutoMarqueeText text={model.sourceLabel} slot="source" />
                          ) : null}
                          {model.sourceLabel && model.effortLabel ? (
                            <span aria-hidden className="shrink-0 opacity-60">
                              ·
                            </span>
                          ) : null}
                          {model.effortLabel ? (
                            <AutoMarqueeText
                              text={model.effortLabel}
                              slot="effort"
                              effortTier={effortTier}
                              className={cn(
                                'shrink-0 whitespace-nowrap',
                                effortTier === 'low' &&
                                  'font-medium text-sky-600 dark:text-sky-400',
                                effortTier === 'medium' &&
                                  'font-medium text-blue-600 dark:text-blue-400',
                                effortTier === 'high' &&
                                  'font-medium text-indigo-600 dark:text-indigo-400',
                                effortTier === 'xhigh' &&
                                  'font-medium text-lumesec/90 dark:text-lumesec-soft',
                                effortTier === 'max' &&
                                  'font-semibold text-lumesec dark:text-lumesec-soft'
                              )}
                            />
                          ) : null}
                        </>
                      ) : (
                        <AutoMarqueeText text={model.detail} slot="detail" />
                      )}
                    </span>
                  )}
                </span>
                {model.meter && (
                  <ModelPickerEffortMeter
                    levels={model.meter.choices}
                    value={model.meter.currentValue}
                  />
                )}
                {model.fast !== undefined && (
                  <span
                    data-model-trigger-status=""
                    className="ms-1 inline-flex h-4 w-[24px] shrink-0 items-center justify-center"
                  >
                    <Zap
                      aria-hidden
                      data-model-trigger-fast={model.fast ? 'on' : 'off'}
                      className={cn(
                        'size-3.5 translate-x-0.5 -translate-y-px scale-x-75 scale-y-110',
                        !model.fast && 'opacity-50'
                      )}
                      strokeWidth={2.25}
                    />
                  </span>
                )}
                <span
                  data-model-trigger-status=""
                  className="ms-1 inline-flex h-4 shrink-0 items-center ps-1 text-muted-foreground"
                >
                  {chevron}
                </span>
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
