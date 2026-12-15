import { beforeEach, describe, expect, it } from 'vitest'
import {
  readStartupTimeToTypeMarksForTests,
  recordRendererStartupTimeToTypeMetric,
  recordWindowReadyToShow,
  resetStartupTimeToTypeRecorderForTests
} from './startup-time-to-type-recorder'

beforeEach(() => {
  delete process.env.TAVRO_STARTUP_DIAGNOSTICS
  resetStartupTimeToTypeRecorderForTests()
})

describe('startup time-to-type recorder', () => {
  it('records main and renderer phases once, ignoring duplicates and unrelated renderer steps', () => {
    expect(recordRendererStartupTimeToTypeMetric('renderer-fetch-settings-done')).toBe(false)
    recordWindowReadyToShow()
    expect(recordRendererStartupTimeToTypeMetric('renderer-composer_time_to_type')).toBe(true)
    expect(recordRendererStartupTimeToTypeMetric('renderer-composer_time_to_type')).toBe(true)
    const beforeSession = readStartupTimeToTypeMarksForTests()
    expect(beforeSession.composerTimeToTypeMs).not.toBeNull()
    expect(recordRendererStartupTimeToTypeMetric('renderer-session_restored')).toBe(true)

    const marks = readStartupTimeToTypeMarksForTests()
    expect(marks.windowReadyToShowMs).not.toBeNull()
    expect(marks.composerTimeToTypeMs).toBe(beforeSession.composerTimeToTypeMs)
    expect(marks.sessionRestoredMs).not.toBeNull()
    expect(marks.sessionRestoredMs).toBeGreaterThanOrEqual(marks.composerTimeToTypeMs ?? 0)
  })
})
