export function resolveHostLocale(): string {
  try {
    const locale = Intl.DateTimeFormat().resolvedOptions().locale
    return locale && locale.trim().length > 0 ? locale.trim() : 'en-US'
  } catch {
    return 'en-US'
  }
}
