/** Format a Grok quota reset in the UI language. The main process string follows the OS locale. */
export function formatGrokResetWhen(
  resetsAt: number | null | undefined,
  locale: string
): string | null {
  if (resetsAt == null || !Number.isFinite(resetsAt)) {
    return null
  }
  const date = new Date(resetsAt)
  const sameDay = date.toDateString() === new Date().toDateString()
  return sameDay
    ? date.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' })
    : date.toLocaleDateString(locale, { weekday: 'short', hour: 'numeric', minute: '2-digit' })
}
