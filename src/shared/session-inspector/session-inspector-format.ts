import type { RequestTool } from './session-inspector-types'

export type CacheHitTone = 'zero' | 'low' | 'amber' | 'green'

function isChineseLocale(locale?: string): boolean {
  return !locale || locale.toLowerCase().startsWith('zh')
}

function trimTrailingZero(value: string): string {
  return value.endsWith('.0') ? value.slice(0, -2) : value
}

export function formatInspectorTokens(tokens: number, locale = 'zh'): string {
  const safe = Math.max(0, Math.round(tokens))
  if (isChineseLocale(locale)) {
    if (safe >= 10_000) {
      return `${trimTrailingZero((safe / 10_000).toFixed(1))}万`
    }
    return String(safe)
  }
  if (safe >= 1_000_000) {
    return `${trimTrailingZero((safe / 1_000_000).toFixed(1))}M`
  }
  if (safe >= 1_000) {
    return `${trimTrailingZero((safe / 1_000).toFixed(1))}k`
  }
  return String(safe)
}

export function formatInspectorShare(tokens: number, percent: number): string {
  if (tokens <= 0) {
    return '0%'
  }
  if (percent > 0 && percent < 1) {
    return '<1%'
  }
  const rounded = Math.round(percent)
  return rounded < 1 ? '<1%' : `${rounded}%`
}

export function formatInspectorDuration(durationMs: number, locale = 'zh'): string {
  const seconds = Math.max(0, Math.round(durationMs / 1000))
  const zh = isChineseLocale(locale)
  if (seconds < 60) {
    return zh ? `${seconds} 秒` : `${seconds}s`
  }
  const minutes = Math.floor(seconds / 60)
  const rest = seconds % 60
  if (zh) {
    return rest === 0 ? `${minutes} 分` : `${minutes} 分 ${rest} 秒`
  }
  return rest === 0 ? `${minutes}m` : `${minutes}m ${rest}s`
}

export function cacheHitTone(percent: number): CacheHitTone {
  if (percent <= 0) {
    return 'zero'
  }
  if (percent >= 90) {
    return 'green'
  }
  if (percent >= 70) {
    return 'amber'
  }
  return 'low'
}

export function summarizeRequestTools(tools: readonly RequestTool[], replyLabel = '回复'): string {
  if (tools.length === 0) {
    return replyLabel
  }
  if (tools.length === 1 && tools[0]?.kind === 'reply') {
    return replyLabel
  }
  const first = tools[0]?.name ?? replyLabel
  const label = first.length <= 10 ? first : `${first.slice(0, 4).replace(/_+$/, '')}...`
  const extra = tools.length - 1
  return extra > 0 ? `${label} +${extra}` : label
}
