export const DEFAULT_APP_FONT_FAMILY = 'system-ui'

// Legacy shipped defaults treated as the system default so existing profiles adopt T3 Code's system font stack across all pages.
const LEGACY_DEFAULT_APP_FONT_FAMILIES = new Set(['dm sans', 'geist', 'system-ui', '-apple-system'])

export function isDefaultAppFontFamily(fontFamily: string | null | undefined): boolean {
  const trimmed = fontFamily?.trim() ?? ''
  return trimmed === '' || LEGACY_DEFAULT_APP_FONT_FAMILIES.has(trimmed.toLowerCase())
}
