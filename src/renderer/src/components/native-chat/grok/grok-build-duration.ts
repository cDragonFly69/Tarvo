/** Grok Build clock: Chinese uses 秒/分钟, English uses s / m s. Other agents keep the shared formatter. */
export function formatGrokBuildDuration(seconds: number, locale: string): string {
  const total = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0
  const lower = locale.toLowerCase()
  if (!lower.startsWith('zh')) {
    if (total < 60) {
      return `${total}s`
    }
    const minutes = Math.floor(total / 60)
    const rest = total % 60
    if (minutes < 60) {
      return `${minutes}m ${rest}s`
    }
    return `${Math.floor(minutes / 60)}h ${minutes % 60}m ${rest}s`
  }
  const minute = lower.includes('hant') || lower.includes('tw') ? '分鐘' : '分钟'
  if (total < 60) {
    return `${total}秒`
  }
  const minutes = Math.floor(total / 60)
  const rest = total % 60
  if (minutes < 60) {
    return rest === 0 ? `${minutes}${minute}` : `${minutes}${minute}${rest}秒`
  }
  const hours = Math.floor(minutes / 60)
  const hour = lower.includes('hant') || lower.includes('tw') ? '小時' : '小时'
  const minutePart = minutes % 60
  return rest === 0
    ? `${hours}${hour}${minutePart}${minute}`
    : `${hours}${hour}${minutePart}${minute}${rest}秒`
}
