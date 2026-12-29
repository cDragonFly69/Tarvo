// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { Translate } from '@/i18n/use-translate'
import {
  DEFAULT_STATUS_BAR_TIME_ZONE,
  formatStatusBarClockDate,
  formatStatusBarClockTime,
  formatStatusBarNumericDate,
  formatTimeZoneDifference,
  formatTimeZoneOffsetLabel,
  resolveEffectiveTimeZone,
  STATUS_BAR_CLOCK_STORAGE_KEY,
  SYSTEM_TIME_ZONE_OPTION
} from './status-bar-clock-format'
import { ClockStatusSegment } from './ClockStatusSegment'

const mockTranslate = ((
  _key: string,
  fallback?: string,
  options?: Record<string, unknown>
): string => {
  let text = fallback ?? _key
  if (options) {
    for (const [k, v] of Object.entries(options)) {
      text = text.replaceAll(`{{${k}}}`, String(v))
    }
  }
  return text
}) as unknown as Translate

vi.mock('@/i18n/use-translate', () => ({
  useTranslate: () => mockTranslate,
  useIntlLocale: () => 'en-US'
}))

const FIXED_UTC_MS = Date.UTC(2026, 11, 28, 9, 15, 30) // 2026-12-28 09:15:30 UTC -> 17:15:30 Asia/Shanghai

function renderClock(): ReturnType<typeof render> {
  return render(
    <TooltipProvider>
      <div data-testid="outside">Outside area</div>
      <ClockStatusSegment />
    </TooltipProvider>
  )
}

beforeEach(() => {
  window.localStorage.clear()
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('status-bar-clock-format', () => {
  it('keeps the calendar date in the selected zone across New Year', () => {
    const instant = new Date('2026-12-31T15:00:00Z')
    expect(formatStatusBarNumericDate(instant, 'Asia/Shanghai')).toBe('2026-12-31')
    expect(formatStatusBarNumericDate(instant, 'Asia/Tokyo')).toBe('2027-01-01')
    expect(formatStatusBarNumericDate(instant, 'America/Los_Angeles')).toBe('2026-12-31')
  })

  it('formats 24-hour time, date, and UTC offsets across time zones', () => {
    const fixedDate = new Date(FIXED_UTC_MS)

    expect(formatStatusBarClockTime(fixedDate, 'en-US', 'Asia/Shanghai')).toBe('17:15:30')
    expect(formatStatusBarClockTime(fixedDate, 'en-US', 'Asia/Tokyo')).toBe('18:15:30')
    expect(formatStatusBarClockTime(fixedDate, 'en-US', 'UTC')).toBe('09:15:30')
    expect(formatStatusBarClockDate(fixedDate, 'en-US', 'Asia/Shanghai')).toContain('2026')

    expect(formatTimeZoneOffsetLabel(fixedDate, 'Asia/Shanghai')).toBe('UTC+8')
    expect(formatTimeZoneOffsetLabel(fixedDate, 'America/New_York')).toBe('UTC-5')
    expect(formatTimeZoneOffsetLabel(fixedDate, 'UTC')).toBe('UTC')
    expect(formatTimeZoneOffsetLabel(fixedDate, 'Asia/Kolkata')).toBe('UTC+5:30')
  })

  it('computes plain-language difference relative to computer time zone', () => {
    const fixedDate = new Date(FIXED_UTC_MS)

    expect(
      formatTimeZoneDifference(fixedDate, 'Asia/Shanghai', 'Asia/Shanghai', mockTranslate)
    ).toBe('Same as computer')
    expect(formatTimeZoneDifference(fixedDate, 'Asia/Tokyo', 'Asia/Shanghai', mockTranslate)).toBe(
      '1h ahead of computer'
    )
    expect(
      formatTimeZoneDifference(fixedDate, 'America/New_York', 'Asia/Shanghai', mockTranslate)
    ).toBe('13h behind computer')
  })

  it('resolves system option and falls back to Asia/Shanghai for invalid zones', () => {
    expect(resolveEffectiveTimeZone(SYSTEM_TIME_ZONE_OPTION, 'Europe/London')).toBe('Europe/London')
    expect(resolveEffectiveTimeZone('Invalid/Zone', 'Europe/London')).toBe(
      DEFAULT_STATUS_BAR_TIME_ZONE
    )
  })
})

describe('ClockStatusSegment', () => {
  it('renders Muyu-style tabular clock defaulting to Asia/Shanghai', () => {
    vi.useFakeTimers()
    vi.setSystemTime(FIXED_UTC_MS)

    renderClock()

    const trigger = screen.getByRole('button', { name: /17:15:30/ })
    expect(trigger.hasAttribute('data-status-bar-clock')).toBe(true)
    const timeEl = trigger.querySelector('[data-status-bar-clock-time]')
    const tzEl = trigger.querySelector('[data-status-bar-clock-tz]')
    expect(timeEl?.textContent).toBe('17:15:30')
    expect(timeEl?.className).toContain('font-mono')
    expect(timeEl?.className).toContain('tabular-nums')
    expect(tzEl?.textContent).toBe('UTC+8')
  })

  it('opens popover on click, switches and persists time zone, and closes via button/Esc/outside', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.UTC(2026, 11, 31, 15, 15, 30))

    renderClock()

    const trigger = screen.getByRole('button', { name: /2026-12-31 23:15:30/ })
    fireEvent.click(trigger)

    expect(document.querySelector('[data-status-bar-clock-popover]')).not.toBeNull()
    expect(screen.getByText('Time & Time Zone')).toBeTruthy()

    const tokyoOption = document.querySelector<HTMLButtonElement>(
      '[data-status-bar-clock-option="Asia/Tokyo"]'
    )
    expect(tokyoOption).not.toBeNull()
    fireEvent.click(tokyoOption!)

    expect(window.localStorage.getItem(STATUS_BAR_CLOCK_STORAGE_KEY)).toBe('Asia/Tokyo')
    expect(trigger.querySelector('[data-status-bar-clock-date]')?.textContent).toBe('2027-01-01')
    expect(trigger.querySelector('[data-status-bar-clock-time]')?.textContent).toBe('00:15:30')
    expect(document.querySelector('[data-status-bar-clock-popover]')?.textContent).toContain(
      'Fri, Jan 1, 2027'
    )
    expect(trigger.querySelector('[data-status-bar-clock-tz]')?.textContent).toBe('UTC+9')

    // 1) Close via top-right close (×) button
    const closeBtn = document.querySelector<HTMLButtonElement>('[data-status-bar-clock-close]')
    expect(closeBtn).not.toBeNull()
    fireEvent.click(closeBtn!)
    await waitFor(() =>
      expect(document.querySelector('[data-status-bar-clock-popover]')).toBeNull()
    )

    // 2) Reopen and close via Escape key
    fireEvent.click(trigger)
    expect(document.querySelector('[data-status-bar-clock-popover]')).not.toBeNull()
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    await waitFor(() =>
      expect(document.querySelector('[data-status-bar-clock-popover]')).toBeNull()
    )

    // 3) Reopen and close via clicking outside
    fireEvent.click(trigger)
    expect(document.querySelector('[data-status-bar-clock-popover]')).not.toBeNull()
    const outside = screen.getByTestId('outside')
    await waitFor(() => {
      fireEvent.pointerDown(outside, { button: 0, pointerType: 'mouse' })
      fireEvent.pointerUp(outside, { button: 0, pointerType: 'mouse' })
      fireEvent.click(outside)
      expect(document.querySelector('[data-status-bar-clock-popover]')).toBeNull()
    })
  })

  it('ticks every second, pauses when document is hidden, and cleans up on unmount', () => {
    vi.useFakeTimers()
    vi.setSystemTime(FIXED_UTC_MS)

    const visibilityGetter = vi.spyOn(document, 'visibilityState', 'get')
    visibilityGetter.mockReturnValue('visible')

    const { unmount } = renderClock()
    const timeEl = document.querySelector('[data-status-bar-clock-time]')
    expect(timeEl?.textContent).toBe('17:15:30')

    // Advance by 1.05s -> ticks to 17:15:31
    act(() => {
      vi.advanceTimersByTime(1050)
    })
    expect(timeEl?.textContent).toBe('17:15:31')

    // Hide document -> timer is cleared and stops ticking
    visibilityGetter.mockReturnValue('hidden')
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(vi.getTimerCount()).toBe(0)

    act(() => {
      vi.advanceTimersByTime(5000)
    })
    expect(timeEl?.textContent).toBe('17:15:31')

    // Become visible again -> syncs immediately to current clock and resumes
    visibilityGetter.mockReturnValue('visible')
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(timeEl?.textContent).toBe('17:15:36')
    expect(vi.getTimerCount()).toBe(1)

    // Unmount -> cleans up all timers
    unmount()
    expect(vi.getTimerCount()).toBe(0)
  })
})
