export const STARTUP_METRIC_WINDOW_READY_TO_SHOW = 'window_ready_to_show'
export const STARTUP_METRIC_COMPOSER_TIME_TO_TYPE = 'composer_time_to_type'
export const STARTUP_METRIC_SESSION_RESTORED = 'session_restored'
export const STARTUP_TIME_TO_TYPE_SUMMARY_EVENT = 'startup-time-to-type'

export type StartupTimeToTypeMetric =
  | typeof STARTUP_METRIC_WINDOW_READY_TO_SHOW
  | typeof STARTUP_METRIC_COMPOSER_TIME_TO_TYPE
  | typeof STARTUP_METRIC_SESSION_RESTORED

export type StartupTimeToTypeMarks = Readonly<{
  windowReadyToShowMs: number | null
  composerTimeToTypeMs: number | null
  sessionRestoredMs: number | null
}>

export const EMPTY_STARTUP_TIME_TO_TYPE_MARKS: StartupTimeToTypeMarks = {
  windowReadyToShowMs: null,
  composerTimeToTypeMs: null,
  sessionRestoredMs: null
}

export function recordStartupTimeToTypeMark(
  marks: StartupTimeToTypeMarks,
  metric: StartupTimeToTypeMetric,
  atMs: number
): StartupTimeToTypeMarks {
  const rounded = Math.round(atMs)
  if (metric === STARTUP_METRIC_WINDOW_READY_TO_SHOW) {
    return marks.windowReadyToShowMs === null ? { ...marks, windowReadyToShowMs: rounded } : marks
  }
  if (metric === STARTUP_METRIC_COMPOSER_TIME_TO_TYPE) {
    return marks.composerTimeToTypeMs === null ? { ...marks, composerTimeToTypeMs: rounded } : marks
  }
  return marks.sessionRestoredMs === null ? { ...marks, sessionRestoredMs: rounded } : marks
}

export function isStartupTimeToTypeComplete(marks: StartupTimeToTypeMarks): boolean {
  return (
    marks.windowReadyToShowMs !== null &&
    marks.composerTimeToTypeMs !== null &&
    marks.sessionRestoredMs !== null
  )
}

export function buildStartupTimeToTypeSummaryDetails(
  marks: StartupTimeToTypeMarks
): Record<string, number | null> {
  const windowMs = marks.windowReadyToShowMs
  return {
    window_ready_to_show_ms: windowMs,
    session_restored_ms: marks.sessionRestoredMs,
    composer_time_to_type_ms: marks.composerTimeToTypeMs,
    window_ready_to_session_ms:
      windowMs !== null && marks.sessionRestoredMs !== null
        ? marks.sessionRestoredMs - windowMs
        : null,
    window_ready_to_composer_ms:
      windowMs !== null && marks.composerTimeToTypeMs !== null
        ? marks.composerTimeToTypeMs - windowMs
        : null,
    session_to_composer_ms:
      marks.sessionRestoredMs !== null && marks.composerTimeToTypeMs !== null
        ? marks.composerTimeToTypeMs - marks.sessionRestoredMs
        : null
  }
}

/** Maps any metric event name, including renderer-prefixed diagnostics, to its canonical phase. */
export function startupMetricFromEventName(event: string): StartupTimeToTypeMetric | null {
  const normalized = event.startsWith('renderer-') ? event.slice('renderer-'.length) : event
  if (
    normalized === STARTUP_METRIC_WINDOW_READY_TO_SHOW ||
    normalized === STARTUP_METRIC_COMPOSER_TIME_TO_TYPE ||
    normalized === STARTUP_METRIC_SESSION_RESTORED
  ) {
    return normalized
  }
  return null
}
