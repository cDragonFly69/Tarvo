import { translate } from '@/i18n/i18n'
import { useTranslate, type Translate } from '@/i18n/use-translate'
const KEYS: Readonly<Record<string, string>> = {
  Usage: 'usage',
  'Usage breadcrumb': 'breadcrumb',
  'All environments': 'allEnvironments',
  'No environments': 'noEnvironments',
  'This device': 'thisDevice',
  'All providers': 'allProviders',
  'No providers': 'noProviders',
  '{count} providers': 'providerCount',
  'Past 24 hours': 'past24h',
  '7 days': '7d',
  '30 days': '30d',
  '90 days': '90d',
  Cost: 'cost',
  Tokens: 'tokens',
  Limits: 'limits',
  'Usage log': 'usageLog',
  'Token breakdown': 'tokenBreakdown',
  Skills: 'skills',
  'Usage period': 'period',
  'Usage metric': 'metric',
  'Refresh usage': 'refresh',
  'Refresh limits': 'refreshLimits',
  Close: 'close',
  '{formatted} sessions': 'sessions',
  'API estimate': 'apiEstimate',
  'Unpriced usage details': 'unpricedDetails',
  'API estimate excludes {share} unpriced records.': 'unpricedNotice',
  '{share} of cost · {tokens} tokens': 'costShare',
  '{share} of tokens · {cost}': 'tokenShare',
  'Hourly processed tokens': 'hourlyTokens',
  'Hourly cost': 'hourlyCost',
  'Daily processed tokens': 'dailyTokens',
  'Daily cost': 'dailyCost',
  Totals: 'totals',
  'Processed tokens': 'processedTokens',
  'Cached input': 'cachedInput',
  'Uncached input': 'uncachedInput',
  Output: 'output',
  'Cache savings': 'cacheSavings',
  Unavailable: 'unavailable',
  'Tokens by type': 'tokensByType',
  'Cost by type': 'costByType',
  'Cost by speed': 'costBySpeed',
  Premium: 'premium',
  Breakdown: 'breakdown',
  'Usage breakdown': 'usageBreakdown',
  Model: 'model',
  Hour: 'hour',
  Day: 'day',
  Share: 'share',
  Unpriced: 'unpriced',
  'Not reported': 'logUnknown',
  'No activity in this window.': 'noActivity',
  'Usage breakdown by time': 'byTime',
  Total: 'total',
  'Hourly processed tokens by provider': 'hourlyTokensByProvider',
  'Hourly cost by provider': 'hourlyCostByProvider',
  'Daily processed tokens by provider': 'dailyTokensByProvider',
  'Daily cost by provider': 'dailyCostByProvider',
  Input: 'input',
  'Cache read': 'cacheRead',
  'Cache write': 'cacheWrite',
  Other: 'other',
  Standard: 'standard',
  Fast: 'fast',
  Ultrafast: 'ultrafast',
  '{hour} today': 'hourToday',
  '{hour} yesterday': 'hourYesterday',
  'Per 1M tokens': 'perMillion',
  'Cache hit': 'cacheHit',
  '{share} of cost': 'modelCostShare',
  'Select an environment to see usage.': 'selectEnvironment',
  'Select an environment to see limits.': 'selectLimitsEnvironment',
  'Historical usage is not available for {providers} on this host.': 'unsupportedProviders',
  'Speed details are not available in these usage records.': 'speedUnavailable',
  'Hourly distribution is unavailable for some sources; these records are excluded from the past 24 hours.':
    'hourlyUnavailable',
  'Model history is unavailable for this snapshot.': 'modelHistoryUnavailable'
}
type Values = Readonly<Record<string, string | number>>
function resolve(t: Translate, source: string, values?: Values): string {
  const message =
    source === '{count, plural, one {{formatted} session} other {{formatted} sessions}}'
      ? '{formatted} sessions'
      : source
  const key = KEYS[message]
  if (!key) {
    throw new Error(`Unregistered T3 usage message: ${source}`)
  }
  return t(`t3Usage.source.${key}`, message.replace(/\{(\w+)\}/g, '{{$1}}'), values)
}
export function usageMessage(source: string, values?: Values): string {
  return resolve(translate, source, values)
}
export function useUsageMessages() {
  const t = useTranslate()
  return (source: string, values?: Values) => resolve(t, source, values)
}
