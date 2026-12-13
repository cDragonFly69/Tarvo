import { fontFamilyListBuilder } from '../../../../shared/styles/font-family-list'

// Match T3 Code's native system-first sans stack so macOS renders SF Pro + PingFang SC cleanly.
const APP_FONT_FALLBACKS = [
  '-apple-system',
  'BlinkMacSystemFont',
  'Inter Variable',
  'Segoe UI',
  'system-ui',
  'sans-serif'
] as const

export const buildAppFontFamily = fontFamilyListBuilder(APP_FONT_FALLBACKS)
