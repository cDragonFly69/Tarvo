import {
  usageDailyAggregateKey,
  type UsageAttributedEventFields,
  type UsageDailyAggregate,
  type UsageMetricFold
} from './usage-rollup-records'

export function foldUsageDailyEvent<TEvent extends UsageAttributedEventFields, TMetric>(
  dailyByKey: Map<string, UsageDailyAggregate<TMetric>>,
  event: TEvent,
  eventMetric: TMetric,
  metric: UsageMetricFold<TEvent, TMetric>,
  day: string
): void {
  const key = usageDailyAggregateKey(event, day)
  let daily = dailyByKey.get(key)
  if (!daily) {
    daily = {
      day,
      model: event.model,
      projectKey: event.projectKey,
      projectLabel: event.projectLabel,
      repoId: event.repoId,
      worktreeId: event.worktreeId,
      eventCount: 0,
      inputTokens: 0,
      cachedInputTokens: 0,
      outputTokens: 0,
      reasoningOutputTokens: 0,
      totalTokens: 0,
      ...metric.empty()
    }
    dailyByKey.set(key, daily)
  }
  daily.eventCount++
  daily.inputTokens += event.inputTokens
  daily.cachedInputTokens += event.cachedInputTokens
  daily.outputTokens += event.outputTokens
  daily.reasoningOutputTokens += event.reasoningOutputTokens
  daily.totalTokens += event.totalTokens
  metric.fold(daily, eventMetric)
}
