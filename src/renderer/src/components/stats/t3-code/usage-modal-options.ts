export const USAGE_WINDOW_OPTIONS = [
  { value: '24h', label: 'Past 24 hours' },
  { value: '7d', label: '7 days' },
  { value: '30d', label: '30 days' },
  { value: '90d', label: '90 days' }
] as const
export const USAGE_METRIC_OPTIONS = [
  { value: 'cost', label: 'Cost' },
  { value: 'tokens', label: 'Tokens' },
  { value: 'limits', label: 'Limits' },
  { value: 'log', label: 'Usage log' },
  { value: 'breakdown', label: 'Token breakdown' },
  { value: 'skills', label: 'Skills' }
] as const
export type UsageWindowRange = (typeof USAGE_WINDOW_OPTIONS)[number]['value']
export function isUsageWindowOption(value: string): value is UsageWindowRange {
  return USAGE_WINDOW_OPTIONS.some((option) => option.value === value)
}
export type UsageMetricTab = (typeof USAGE_METRIC_OPTIONS)[number]['value']
export function isUsageMetricTab(value: string): value is UsageMetricTab {
  return USAGE_METRIC_OPTIONS.some((option) => option.value === value)
}
