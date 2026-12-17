import { isDefaultAppFontFamily } from '../../../../shared/app-lifecycle/appearance/app-font-family'
import { fontFamilyListBuilder } from '../../../../shared/styles/font-family-list'

// Match T3 Code's native system-first sans stack so every page renders SF Pro + PingFang SC cleanly on macOS.
const APP_FONT_FALLBACKS = [
  'SF Pro Text',
  '-apple-system',
  'BlinkMacSystemFont',
  'Inter Variable',
  'PingFang SC',
  'Hiragino Sans GB',
  'Segoe UI',
  'system-ui',
  'sans-serif'
] as const

const buildCustomAppFontFamily = fontFamilyListBuilder(APP_FONT_FALLBACKS)
const DEFAULT_APP_FONT_STACK = buildCustomAppFontFamily('')

export function buildAppFontFamily(fontFamily: string | null | undefined): string {
  if (isDefaultAppFontFamily(fontFamily)) {
    return DEFAULT_APP_FONT_STACK
  }
  return buildCustomAppFontFamily(fontFamily)
}
