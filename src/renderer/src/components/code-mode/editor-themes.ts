import type { CSSProperties } from 'react'
const schemes: Record<string, string> = {
  'One Dark Pro': '282c34 abb2bf c678dd 98c379 61afef e5c07b d19a66 828997 e06c75',
  'GitHub Dark': '0d1117 e6edf3 ff7b72 a5d6ff d2a8ff ffa657 79c0ff 8b949e 79c0ff',
  'GitHub Light': 'ffffff 24292f cf222e 0a3069 8250df 953800 0550ae 57606a 0550ae',
  'Tokyo Night': '1a1b26 c0caf5 bb9af7 9ece6a 7aa2f7 2ac3de ff9e64 7982a9 f7768e',
  Dracula: '282a36 f8f8f2 ff79c6 f1fa8c 50fa7b 8be9fd bd93f9 8795c3 8be9fd',
  'Catppuccin Mocha': '1e1e2e cdd6f4 cba6f7 a6e3a1 89b4fa f9e2af fab387 9399b2 f38ba8',
  'Catppuccin Latte': 'eff1f5 4c4f69 8839ef 407d14 1e66f5 9b6200 d04a10 65677e d20f39',
  Nord: '2e3440 d8dee9 81a1c1 a3be8c 88c0d0 8fbcbb b48ead 8b9ab6 ebcB8b',
  'Solarized Dark': '002b36 93a1a1 b4b724 2aa198 48a4df e3ad38 d477a3 839496 cb7040',
  'Solarized Light': 'fdf6e3 586e75 657700 147c75 126da5 936d00 b72b70 657b83 b64116'
}
export const themes = Object.keys(schemes)
const key = 'tavro.tcode.scheme'
export function readTheme(dark: boolean) {
  const value = localStorage.getItem(key)
  return value && themes.includes(value) ? value : dark ? 'One Dark Pro' : 'GitHub Light'
}
export function saveTheme(name: string) {
  if (!themes.includes(name)) {
    throw new Error('Unknown theme')
  }
  localStorage.setItem(key, name)
}
export function editorStyle(
  name: string,
  ligatures: boolean
): CSSProperties & Record<`--${string}`, string> {
  const [bg, fg, keyword, string, fn, type, number, comment, property] = schemes[name]
    .split(' ')
    .map((hex) => `#${hex}`)
  return {
    '--editor-surface': bg,
    '--foreground': fg,
    '--muted-foreground': comment,
    '--ring': fn,
    '--border': 'color-mix(in srgb, var(--foreground) 14%, transparent)',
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
    '--openidea-guide': 'linear-gradient(var(--border), var(--border))',
    '--openidea-guide-active': `linear-gradient(${comment},${comment})`,
    '--openidea-guide-brace': `linear-gradient(${fn},${fn})`,
    backgroundColor: bg,
    color: fg,
    fontVariantLigatures: ligatures ? 'normal' : 'none',
    WebkitFontSmoothing: 'antialiased'
  }
}
