import {
  EMPTY_STARTUP_TIME_TO_TYPE_MARKS,
  STARTUP_METRIC_WINDOW_READY_TO_SHOW,
  STARTUP_TIME_TO_TYPE_SUMMARY_EVENT,
  buildStartupTimeToTypeSummaryDetails,
  isStartupTimeToTypeComplete,
  recordStartupTimeToTypeMark,
  startupMetricFromEventName,
  type StartupTimeToTypeMarks,
  type StartupTimeToTypeMetric
} from '../../../shared/startup/startup-time-to-type-metrics'
import { logStartupMilestone } from './startup-diagnostics'

let marks: StartupTimeToTypeMarks = EMPTY_STARTUP_TIME_TO_TYPE_MARKS
let summaryLogged = false

function logSummaryIfComplete(): void {
  if (summaryLogged || !isStartupTimeToTypeComplete(marks)) {
    return
  }
  summaryLogged = true
  logStartupMilestone(
    STARTUP_TIME_TO_TYPE_SUMMARY_EVENT,
    buildStartupTimeToTypeSummaryDetails(marks)
  )
}

export function recordMainStartupTimeToTypeMetric(
  metric: StartupTimeToTypeMetric,
  details: Record<string, unknown> = {}
): void {
  const atMs = performance.now()
  marks = recordStartupTimeToTypeMark(marks, metric, atMs)
  logStartupMilestone(metric, { ...details })
  logSummaryIfComplete()
}

/** Renderer diagnostics arrive once per phase; main timestamps receipt so all three phases share one clock. */
export function recordRendererStartupTimeToTypeMetric(
  event: string,
  details: Record<string, unknown> = {}
): boolean {
  const metric = startupMetricFromEventName(event)
  if (!metric) {
    return false
  }
  const atMs = Math.round(performance.now())
  const before = marks
  marks = recordStartupTimeToTypeMark(marks, metric, atMs)
  if (marks === before) {
    return true
  }
  logStartupMilestone(metric, { source: 'renderer', ...details })
  logSummaryIfComplete()
  return true
}

export function recordWindowReadyToShow(): void {
  recordMainStartupTimeToTypeMetric(STARTUP_METRIC_WINDOW_READY_TO_SHOW)
}

export function resetStartupTimeToTypeRecorderForTests(): void {
  marks = EMPTY_STARTUP_TIME_TO_TYPE_MARKS
  summaryLogged = false
}

export function readStartupTimeToTypeMarksForTests(): StartupTimeToTypeMarks {
  return marks
}
