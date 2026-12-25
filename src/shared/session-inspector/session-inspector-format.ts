import type { RequestTool } from './session-inspector-types'

export type CacheHitTone = 'zero' | 'low' | 'amber' | 'green'

export function formatInspectorTokens(tokens: number): string {
  const safe = Math.max(0, Math.round(tokens))
  if (safe >= 10_000) {
    const text = (safe / 10_000).toFixed(1)
    return `${text.endsWith('.0') ? text.slice(0, -2) : text}万`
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

export function formatInspectorDuration(durationMs: number): string {
  const seconds = Math.max(0, Math.round(durationMs / 1000))
  if (seconds < 60) {
    return `${seconds} 秒`
  }
  const minutes = Math.floor(seconds / 60)
  const rest = seconds % 60
  return rest === 0 ? `${minutes} 分` : `${minutes} 分 ${rest} 秒`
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

export function summarizeRequestTools(tools: readonly RequestTool[]): string {
  if (tools.length === 0) {
    return '回复'
  }
  if (tools.length === 1 && tools[0]?.kind === 'reply') {
    return '回复'
  }
  const first = tools[0]?.name ?? '回复'
  const label = first.length <= 10 ? first : `${first.slice(0, 4).replace(/_+$/, '')}...`
  const extra = tools.length - 1
  return extra > 0 ? `${label} +${extra}` : label
}
