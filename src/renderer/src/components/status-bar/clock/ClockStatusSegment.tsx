import React, { useEffect, useState } from 'react'
import { Check, Clock, Globe, X } from 'lucide-react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { STATUS_BAR_CONTEXT_MENU_EXEMPT_PROPS } from '../composition/status-bar-context-menu-policy'
import {
  formatStatusBarClockDate,
  formatStatusBarClockShortTime,
  formatStatusBarClockTime,
  formatStatusBarNumericDate,
  formatTimeZoneDifference,
  formatTimeZoneOffsetLabel,
  getSystemTimeZone,
  getTimeZoneDisplayName,
  readSavedStatusBarTimeZone,
  resolveEffectiveTimeZone,
  saveStatusBarTimeZone,
  STATUS_BAR_TIME_ZONE_PRESETS,
  SYSTEM_TIME_ZONE_OPTION
} from './status-bar-clock-format'

const SECOND_MS = 1000
const MINUTE_MS = 60_000
const CLOCK_TICK_BUFFER_MS = 20

/** Drift-free ticker on each `intervalMs` boundary that pauses while the document is hidden. */
function useAlignedClock(intervalMs: number): number {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    let timer: number | null = null

    const clearTimer = (): void => {
      if (timer !== null) {
        window.clearTimeout(timer)
        timer = null
      }
    }

    const schedule = (): void => {
      clearTimer()
      if (document.visibilityState === 'hidden') {
        return
      }
      const delay = intervalMs - (Date.now() % intervalMs) + CLOCK_TICK_BUFFER_MS
      timer = window.setTimeout(() => {
        setNow(Date.now())
        schedule()
      }, delay)
    }

    const syncVisibility = (): void => {
      if (document.visibilityState === 'hidden') {
        clearTimer()
        return
      }
      setNow(Date.now())
      schedule()
    }

    syncVisibility()
    document.addEventListener('visibilitychange', syncVisibility)
    window.addEventListener('focus', syncVisibility)

    return () => {
      clearTimer()
      document.removeEventListener('visibilitychange', syncVisibility)
      window.removeEventListener('focus', syncVisibility)
    }
  }, [intervalMs])

  return now
}

export type ClockStatusSegmentProps = {
  className?: string
  /** The top bar shows hours and minutes, and a zone only when it isn't this computer's. */
  placement?: 'status-bar' | 'top-bar'
}

export function ClockStatusSegment({
  className,
  placement = 'status-bar'
}: ClockStatusSegmentProps): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const inTopBar = placement === 'top-bar'
  const [open, setOpen] = useState(false)
  const now = useAlignedClock(inTopBar && !open ? MINUTE_MS : SECOND_MS)
  const [tooltipOpen, setTooltipOpen] = useState(false)
  const [selectedTimeZone, setSelectedTimeZone] = useState<string>(() =>
    readSavedStatusBarTimeZone()
  )

  const date = new Date(now)
  const systemTimeZone = getSystemTimeZone()
  const effectiveTimeZone = resolveEffectiveTimeZone(selectedTimeZone, systemTimeZone)
  const dateText = formatStatusBarClockDate(date, locale, effectiveTimeZone)
  const numericDate = formatStatusBarNumericDate(date, effectiveTimeZone)
  const timeText = formatStatusBarClockTime(date, locale, effectiveTimeZone)
  const offsetLabel = formatTimeZoneOffsetLabel(date, effectiveTimeZone)
  const activeZoneLabel =
    selectedTimeZone === SYSTEM_TIME_ZONE_OPTION
      ? getTimeZoneDisplayName(systemTimeZone, t, systemTimeZone)
      : getTimeZoneDisplayName(selectedTimeZone, t, systemTimeZone)

  const systemDateText = formatStatusBarClockDate(date, locale, systemTimeZone)
  const systemTimeText = formatStatusBarClockTime(date, locale, systemTimeZone)
  const systemOffsetLabel = formatTimeZoneOffsetLabel(date, systemTimeZone)
  const systemZoneLabel = getTimeZoneDisplayName(systemTimeZone, t, systemTimeZone)
  const differenceLabel = formatTimeZoneDifference(date, effectiveTimeZone, systemTimeZone, t)
  const isDifferentFromSystem = effectiveTimeZone !== systemTimeZone

  const ariaLabel = t('statusBar.clock.ariaLabel', 'Current time {{time}}, {{zone}} ({{offset}})', {
    time: `${numericDate} ${timeText}`,
    zone: activeZoneLabel,
    offset: offsetLabel
  })

  const handleSelectTimeZone = (nextSelection: string): void => {
    setSelectedTimeZone(nextSelection)
    saveStatusBarTimeZone(nextSelection)
  }

  return (
    <Popover
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen)
        if (nextOpen) {
          setTooltipOpen(false)
        }
      }}
    >
      <Tooltip open={open ? false : tooltipOpen} onOpenChange={setTooltipOpen}>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <button
              type="button"
              data-status-bar-clock=""
              {...STATUS_BAR_CONTEXT_MENU_EXEMPT_PROPS}
              className={cn(
                'inline-flex shrink-0 cursor-pointer items-center gap-[0.5ch] rounded px-[0.5ch] py-0.5 tabular-nums text-muted-foreground opacity-100 transition-colors hover:bg-accent/70 hover:text-foreground aria-expanded:bg-accent aria-expanded:text-foreground select-none',
                inTopBar && 'h-7 gap-1.5 rounded-md px-2 text-[13px]',
                className
              )}
              aria-label={ariaLabel}
            >
              {inTopBar ? (
                <>
                  <span data-status-bar-clock-time="">
                    {formatStatusBarClockShortTime(date, locale, effectiveTimeZone)}
                  </span>
                  {isDifferentFromSystem ? (
                    <span data-status-bar-clock-tz="" className="text-2xs">
                      {offsetLabel}
                    </span>
                  ) : null}
                </>
              ) : (
                <>
                  <span data-status-bar-clock-date="" className="hidden @[16ch]/clock:inline">
                    <span className="hidden @[21ch]/clock:inline">{numericDate.slice(0, 5)}</span>
                    {numericDate.slice(5)}
                  </span>
                  <span
                    data-status-bar-clock-time=""
                    className="font-mono tabular-nums text-foreground"
                  >
                    {timeText}
                  </span>
                  <span
                    data-status-bar-clock-tz=""
                    className={cn(
                      'hidden text-[10.5px] text-muted-foreground/80',
                      offsetLabel.length <= 5 ? '@[25.5ch]/clock:inline' : '@[30ch]/clock:inline'
                    )}
                  >
                    {offsetLabel}
                  </span>
                </>
              )}
            </button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent
          side={inTopBar ? 'bottom' : 'top'}
          align="end"
          sideOffset={6}
          className="max-w-64"
        >
          <div className="flex flex-col gap-0.5">
            <span className="font-medium tabular-nums">
              {dateText} {timeText}
            </span>
            <span className="text-muted-foreground">
              {activeZoneLabel} · {offsetLabel}
            </span>
            {isDifferentFromSystem ? (
              <span className="text-muted-foreground">
                {t('statusBar.clock.tooltipComputerTime', 'Computer: {{time}} ({{offset}})', {
                  time: `${systemDateText} ${systemTimeText}`,
                  offset: systemOffsetLabel
                })}
              </span>
            ) : null}
            <span className="text-[11px] text-muted-foreground/80">
              {t('statusBar.clock.tooltipHint', 'Click to switch time zone')}
            </span>
          </div>
        </TooltipContent>
      </Tooltip>

      <PopoverContent
        side={inTopBar ? 'bottom' : 'top'}
        align="end"
        sideOffset={8}
        tone="source-picker"
        {...STATUS_BAR_CONTEXT_MENU_EXEMPT_PROPS}
        data-status-bar-clock-popover=""
        className="flex w-72 max-w-[calc(100vw-1rem)] max-h-(--radix-popover-content-available-height) flex-col"
      >
        <div className="flex items-center justify-between gap-2 border-b border-border/70 px-3 py-2">
          <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
            <Clock className="size-3.5 text-muted-foreground" aria-hidden />
            <span>{t('statusBar.clock.popoverTitle', 'Time & Time Zone')}</span>
          </div>
          <button
            type="button"
            data-status-bar-clock-close=""
            onClick={() => setOpen(false)}
            aria-label={t('statusBar.clock.close', 'Close')}
            className="inline-flex size-6 cursor-pointer items-center justify-center rounded bg-muted text-foreground transition-colors hover:bg-accent"
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>

        <div className="border-b border-border/70 px-3 py-2.5">
          <div className="flex items-baseline justify-between gap-2">
            <span
              data-status-bar-clock-popover-time=""
              className="font-mono text-xl font-semibold tracking-tight tabular-nums text-foreground"
            >
              {timeText}
            </span>
            <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-muted-foreground">
              {offsetLabel}
            </span>
          </div>
          <div className="mt-0.5 flex items-center justify-between gap-2 text-xs text-muted-foreground">
            <span className="tabular-nums">{dateText}</span>
            <span className="truncate">{activeZoneLabel}</span>
          </div>

          <div className="mt-2 grid grid-cols-[1fr_auto] items-center gap-x-2 gap-y-1 rounded-md bg-muted/50 px-2 py-1.5 text-[11px]">
            <div className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
              <Globe className="size-3 shrink-0" aria-hidden />
              <span className="truncate">
                {t('statusBar.clock.computerTimeLabel', 'Computer')} · {systemZoneLabel}
              </span>
            </div>
            <span className="text-right text-muted-foreground">{systemOffsetLabel}</span>
            <span className="tabular-nums">{systemDateText}</span>
            <span className="font-mono tabular-nums text-foreground">{systemTimeText}</span>
          </div>
          <div className="mt-1 text-right text-[11px] text-muted-foreground">{differenceLabel}</div>
        </div>

        <div className="flex min-h-0 flex-col p-1.5">
          <div className="px-2 pb-1 pt-0.5 text-[11px] font-medium text-muted-foreground">
            {t('statusBar.clock.switchZoneHeading', 'Display Time Zone')}
          </div>
          <div
            role="radiogroup"
            aria-label={t('statusBar.clock.switchZoneHeading', 'Display Time Zone')}
            className="flex max-h-52 flex-col gap-0.5 overflow-y-auto scrollbar-sleek"
          >
            {STATUS_BAR_TIME_ZONE_PRESETS.map((preset) => {
              const isSelected = selectedTimeZone === preset.id
              const presetEffectiveZone = resolveEffectiveTimeZone(preset.id, systemTimeZone)
              const presetTime = formatStatusBarClockShortTime(date, locale, presetEffectiveZone)
              const presetOffset = formatTimeZoneOffsetLabel(date, presetEffectiveZone)
              const presetLabel = t(preset.labelKey, preset.defaultLabel)

              return (
                <button
                  key={preset.id}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  data-status-bar-clock-option={preset.id}
                  onClick={() => handleSelectTimeZone(preset.id)}
                  className={cn(
                    'flex w-full cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors hover:bg-accent/70',
                    isSelected ? 'bg-accent/80 text-foreground' : 'text-muted-foreground'
                  )}
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    <Check
                      className={cn(
                        'size-3.5 shrink-0 text-foreground',
                        isSelected ? 'opacity-100' : 'opacity-0'
                      )}
                      aria-hidden
                    />
                    <span className={cn('truncate', isSelected && 'font-medium text-foreground')}>
                      {presetLabel}
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1.5 font-mono text-[11px] tabular-nums">
                    <span className="text-muted-foreground">{presetOffset}</span>
                    <span className="text-foreground">{presetTime}</span>
                  </span>
                </button>
              )
            })}
          </div>
        </div>
      </PopoverContent>
    </Popover>
  )
}
