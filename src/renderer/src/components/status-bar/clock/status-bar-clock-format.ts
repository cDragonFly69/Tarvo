import type { Translate } from '@/i18n/use-translate'

export const DEFAULT_STATUS_BAR_TIME_ZONE = 'Asia/Shanghai'
export const SYSTEM_TIME_ZONE_OPTION = 'system'
export const STATUS_BAR_CLOCK_STORAGE_KEY = 'tavro.statusBar.clockTimeZone'

export type StatusBarTimeZonePreset = {
  readonly id: string
  readonly labelKey: string
  readonly defaultLabel: string
}

export const STATUS_BAR_TIME_ZONE_PRESETS: readonly StatusBarTimeZonePreset[] = [
  {
    id: DEFAULT_STATUS_BAR_TIME_ZONE,
    labelKey: 'statusBar.clock.zones.asiaShanghai',
    defaultLabel: 'Beijing / Shanghai'
  },
  {
    id: SYSTEM_TIME_ZONE_OPTION,
    labelKey: 'statusBar.clock.zones.system',
    defaultLabel: 'Follow computer time'
  },
  {
    id: 'Asia/Tokyo',
    labelKey: 'statusBar.clock.zones.asiaTokyo',
    defaultLabel: 'Tokyo'
  },
  {
    id: 'Asia/Singapore',
    labelKey: 'statusBar.clock.zones.asiaSingapore',
    defaultLabel: 'Singapore'
  },
  {
    id: 'America/Los_Angeles',
    labelKey: 'statusBar.clock.zones.americaLosAngeles',
    defaultLabel: 'Los Angeles'
  },
  {
    id: 'America/New_York',
    labelKey: 'statusBar.clock.zones.americaNewYork',
    defaultLabel: 'New York'
  },
  {
    id: 'Europe/London',
    labelKey: 'statusBar.clock.zones.europeLondon',
    defaultLabel: 'London'
  },
  {
    id: 'UTC',
    labelKey: 'statusBar.clock.zones.utc',
    defaultLabel: 'UTC'
  }
]

export function getSystemTimeZone(): string {
  try {
    const resolved = Intl.DateTimeFormat().resolvedOptions().timeZone
    if (resolved && isValidIanaTimeZone(resolved)) {
      return resolved
    }
  } catch {
    // Fall back to UTC if the runtime cannot report a system time zone.
  }
  return 'UTC'
}

export function isValidIanaTimeZone(timeZone: string): boolean {
  if (!timeZone || timeZone === SYSTEM_TIME_ZONE_OPTION) {
    return false
  }
  try {
    new Intl.DateTimeFormat('en-US', { timeZone })
    return true
  } catch {
    return false
  }
}

export function resolveEffectiveTimeZone(
  selection: string,
  systemTimeZone: string = getSystemTimeZone()
): string {
  if (selection === SYSTEM_TIME_ZONE_OPTION) {
    return isValidIanaTimeZone(systemTimeZone) ? systemTimeZone : DEFAULT_STATUS_BAR_TIME_ZONE
  }
  return isValidIanaTimeZone(selection) ? selection : DEFAULT_STATUS_BAR_TIME_ZONE
}

export function formatStatusBarNumericDate(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(date)
}

export function formatStatusBarClockDate(date: Date, locale: string, timeZone: string): string {
  return new Intl.DateTimeFormat(locale, {
    timeZone,
    weekday: 'short',
    year: 'numeric',
    month: 'short',
    day: 'numeric'
  }).format(date)
}

export function formatStatusBarClockTime(date: Date, locale: string, timeZone: string): string {
  return new Intl.DateTimeFormat(locale, {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23'
  }).format(date)
}

export function formatStatusBarClockShortTime(
  date: Date,
  locale: string,
  timeZone: string
): string {
  return new Intl.DateTimeFormat(locale, {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  }).format(date)
}

export function getTimeZoneOffsetMinutes(date: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23'
  }).formatToParts(date)

  const readPart = (type: Intl.DateTimeFormatPartTypes): number =>
    Number(parts.find((part) => part.type === type)?.value ?? 0)

  const asUtcMs = Date.UTC(
    readPart('year'),
    readPart('month') - 1,
    readPart('day'),
    readPart('hour'),
    readPart('minute'),
    readPart('second')
  )
  // Round to nearest minute to avoid sub-second drift from `date.getMilliseconds()`.
  return Math.round((asUtcMs - date.getTime()) / 60_000)
}

export function formatTimeZoneOffsetLabel(date: Date, timeZone: string): string {
  const offsetMinutes = getTimeZoneOffsetMinutes(date, timeZone)
  if (offsetMinutes === 0) {
    return 'UTC'
  }
  const sign = offsetMinutes > 0 ? '+' : '-'
  const absMinutes = Math.abs(offsetMinutes)
  const hours = Math.floor(absMinutes / 60)
  const minutes = absMinutes % 60
  return minutes === 0
    ? `UTC${sign}${hours}`
    : `UTC${sign}${hours}:${String(minutes).padStart(2, '0')}`
}

export function getTimeZoneDisplayName(
  selectionOrTimeZone: string,
  t: Translate,
  systemTimeZone: string = getSystemTimeZone()
): string {
  const preset = STATUS_BAR_TIME_ZONE_PRESETS.find((item) => item.id === selectionOrTimeZone)
  if (preset) {
    return t(preset.labelKey, preset.defaultLabel)
  }
  if (selectionOrTimeZone === SYSTEM_TIME_ZONE_OPTION) {
    return t('statusBar.clock.zones.system', 'Follow computer time')
  }
  const effective =
    selectionOrTimeZone === SYSTEM_TIME_ZONE_OPTION ? systemTimeZone : selectionOrTimeZone
  const matchingPreset = STATUS_BAR_TIME_ZONE_PRESETS.find((item) => item.id === effective)
  if (matchingPreset) {
    return t(matchingPreset.labelKey, matchingPreset.defaultLabel)
  }
  const city = effective.split('/').pop()?.replaceAll('_', ' ')
  return city || effective
}

function formatHourDelta(absMinutes: number): string {
  const hours = Math.floor(absMinutes / 60)
  const minutes = absMinutes % 60
  if (minutes === 0) {
    return String(hours)
  }
  return `${hours}:${String(minutes).padStart(2, '0')}`
}

export function formatTimeZoneDifference(
  date: Date,
  displayTimeZone: string,
  systemTimeZone: string,
  t: Translate
): string {
  const diffMinutes =
    getTimeZoneOffsetMinutes(date, displayTimeZone) - getTimeZoneOffsetMinutes(date, systemTimeZone)
  if (diffMinutes === 0) {
    return t('statusBar.clock.sameAsComputer', 'Same as computer')
  }
  const delta = formatHourDelta(Math.abs(diffMinutes))
  return diffMinutes > 0
    ? t('statusBar.clock.aheadOfComputer', '{{hours}}h ahead of computer', { hours: delta })
    : t('statusBar.clock.behindComputer', '{{hours}}h behind computer', { hours: delta })
}

export function readSavedStatusBarTimeZone(): string {
  try {
    const raw = window.localStorage.getItem(STATUS_BAR_CLOCK_STORAGE_KEY)
    if (!raw) {
      return DEFAULT_STATUS_BAR_TIME_ZONE
    }
    if (raw === SYSTEM_TIME_ZONE_OPTION || isValidIanaTimeZone(raw)) {
      return raw
    }
  } catch {
    // Ignore unavailable storage (e.g. restricted contexts).
  }
  return DEFAULT_STATUS_BAR_TIME_ZONE
}

export function saveStatusBarTimeZone(selection: string): void {
  try {
    window.localStorage.setItem(STATUS_BAR_CLOCK_STORAGE_KEY, selection)
  } catch {
    // Ignore storage write errors.
  }
}
