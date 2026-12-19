import type { CSSProperties } from 'react'
import {
  isKnownTheme,
  normalizeTheme,
  themeDefinition,
  workbenchPalette
} from './code-theme-palettes'

export {
  normalizeTheme,
  themeKind,
  themes,
  workbenchPalette,
  workbenchStyle,
  type TCodeThemeKind,
  type TCodeWorkbenchPalette,
  type TCodeWorkbenchStyle
} from './code-theme-palettes'

const key = 'tavro.tcode.scheme'

export function readTheme(dark: boolean) {
  const value = localStorage.getItem(key)
  return normalizeTheme(value, dark)
}

export function saveTheme(name: string) {
  if (!isKnownTheme(name)) {
    throw new Error('Unknown theme')
  }
  localStorage.setItem(key, name)
}

export function editorStyle(
  name: string,
  ligatures: boolean,
  dark = true
): CSSProperties & Record<`--${string}`, string> {
  const normalized = normalizeTheme(name, dark)
  const palette = workbenchPalette(normalized, dark)
  const [bg, fg, keyword, string, fn, type, number, comment, property] = themeDefinition(
    normalized,
    dark
  )
    .syntax.split(' ')
    .map((hex) => `#${hex}`)
  return {
    '--editor-surface': palette.editor,
    '--foreground': fg,
    '--muted-foreground': comment,
    '--ring': palette.focusRing,
    '--border': palette.border,
    '--syn-keyword': keyword,
    '--syn-string': string,
    '--syn-function': fn,
    '--syn-function-call': fn,
    '--syn-number': number,
    '--syn-type': type,
    '--syn-comment': comment,
    '--syn-comment-style': 'italic',
    '--syn-variable': fg,
    '--syn-property': property,
    '--syn-attribute': property,
    '--syn-punct': fg,
    '--syn-tag': property,
    '--syn-builtin': type,
    '--syn-constant': number,
    '--syn-regexp': string,
    '--syn-decorator': type,
    '--syn-invalid': property,
    '--syn-doc-comment': comment,
    '--syn-escape': number,
    '--syn-param': property,
    '--openidea-guide': `linear-gradient(${palette.border}, ${palette.border})`,
    '--openidea-guide-active': `linear-gradient(${comment},${comment})`,
    '--openidea-guide-brace': `linear-gradient(${fn},${fn})`,
    backgroundColor: bg,
    color: fg,
    fontVariantLigatures: ligatures ? 'normal' : 'none',
    WebkitFontSmoothing: 'antialiased'
  }
}
