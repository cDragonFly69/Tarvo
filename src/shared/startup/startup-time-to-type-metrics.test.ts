import { describe, expect, it } from 'vitest'
import {
  EMPTY_STARTUP_TIME_TO_TYPE_MARKS,
  buildStartupTimeToTypeSummaryDetails,
  isStartupTimeToTypeComplete,
  recordStartupTimeToTypeMark,
  startupMetricFromEventName
} from './startup-time-to-type-metrics'

describe('startup time-to-type metrics', () => {
  it('keeps the first timestamp per phase and summarizes deltas from window ready', () => {
    let marks = recordStartupTimeToTypeMark(
      EMPTY_STARTUP_TIME_TO_TYPE_MARKS,
      'window_ready_to_show',
      1200.4
    )
    marks = recordStartupTimeToTypeMark(marks, 'window_ready_to_show', 9999)
    marks = recordStartupTimeToTypeMark(marks, 'session_restored', 2400.6)
    marks = recordStartupTimeToTypeMark(marks, 'composer_time_to_type', 2350.2)
    marks = recordStartupTimeToTypeMark(marks, 'composer_time_to_type', 8888)

    expect(isStartupTimeToTypeComplete(marks)).toBe(true)
    expect(marks).toEqual({
      windowReadyToShowMs: 1200,
      composerTimeToTypeMs: 2350,
      sessionRestoredMs: 2401
    })
    expect(buildStartupTimeToTypeSummaryDetails(marks)).toEqual({
      window_ready_to_show_ms: 1200,
      session_restored_ms: 2401,
      composer_time_to_type_ms: 2350,
      window_ready_to_session_ms: 1201,
      window_ready_to_composer_ms: 1150,
      session_to_composer_ms: -51
    })
  })

  it('maps renderer-prefixed diagnostic events to canonical phases', () => {
    expect(startupMetricFromEventName('renderer-window_ready_to_show')).toBe('window_ready_to_show')
    expect(startupMetricFromEventName('renderer-composer_time_to_type')).toBe(
      'composer_time_to_type'
    )
    expect(startupMetricFromEventName('session_restored')).toBe('session_restored')
    expect(startupMetricFromEventName('renderer-fetch-settings-done')).toBeNull()
    expect(isStartupTimeToTypeComplete(EMPTY_STARTUP_TIME_TO_TYPE_MARKS)).toBe(false)
  })
})
