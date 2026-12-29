import { retainUsageEvent } from '../reporting/range-query/usage-event-window'
import type { UsageAttributedEventFields } from './usage-rollup-records'

export function retainedUsageEvent<TMetric extends object>(
  event: UsageAttributedEventFields,
  metric: TMetric
): (UsageAttributedEventFields & TMetric) | undefined {
  if (event.timePrecision === 'session' || !retainUsageEvent(event.timestamp)) {
    return undefined
  }
  return {
    sessionId: event.sessionId,
    timestamp: event.timestamp,
    model: event.model,
    day: event.day,
    projectKey: event.projectKey,
    projectLabel: event.projectLabel,
    repoId: event.repoId,
    worktreeId: event.worktreeId,
    inputTokens: event.inputTokens,
    cachedInputTokens: event.cachedInputTokens,
    outputTokens: event.outputTokens,
    reasoningOutputTokens: event.reasoningOutputTokens,
    totalTokens: event.totalTokens,
    ...metric
  }
}
