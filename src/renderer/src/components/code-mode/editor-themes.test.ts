import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  editorStyle,
  normalizeTheme,
  readTheme,
  saveTheme,
  themeKind,
  themes,
  workbenchPalette,
  workbenchStyle,
  type TCodeWorkbenchPalette
} from './editor-themes'

const DARK_THEMES = [
  'One Dark Pro',
  'GitHub Dark',
  'Tokyo Night',
  'Dracula',
  'Catppuccin Mocha',
  'Nord',
  'Solarized Dark'
]
const LIGHT_THEMES = ['GitHub Light', 'Catppuccin Latte', 'Solarized Light']

const PALETTE_KEYS: readonly (keyof Omit<TCodeWorkbenchPalette, 'kind'>)[] = [
  'surface',
  'header',
  'activity',
  'sidebar',
  'tabbar',
  'tabActive',
  'editor',
  'statusbar',
  'panel',
  'popover',
  'border',
  'text',
  'textMuted',
  'inputBg',
  'inputBorder',
  'hover',
  'accent',
  'accentText',
  'scrollbar',
  'focusRing'
]

function memoryStorage() {
  const items = new Map<string, string>()
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
    clear: () => items.clear()
  }
}

function luminance(hex: string): number {
  const [r, g, b] =
    hex.length === 4
      ? [
          Number.parseInt(hex[1]! + hex[1]!, 16) / 255,
          Number.parseInt(hex[2]! + hex[2]!, 16) / 255,
          Number.parseInt(hex[3]! + hex[3]!, 16) / 255
        ]
      : [
          Number.parseInt(hex.slice(1, 3), 16) / 255,
          Number.parseInt(hex.slice(3, 5), 16) / 255,
          Number.parseInt(hex.slice(5, 7), 16) / 255
        ]
  const linear = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
}

function contrast(a: string, b: string): number {
  const [light, dark] =
    luminance(a) > luminance(b) ? [luminance(a), luminance(b)] : [luminance(b), luminance(a)]
  return (light + 0.05) / (dark + 0.05)
}

afterEach(() => vi.unstubAllGlobals())

describe('TCode workbench theme tokens', () => {
  it('defines a complete palette for every built-in theme', () => {
    expect(themes).toEqual([
      ...DARK_THEMES.slice(0, 2),
      'GitHub Light',
      'Tokyo Night',
      'Dracula',
      'Catppuccin Mocha',
      'Catppuccin Latte',
      'Nord',
      'Solarized Dark',
      'Solarized Light'
    ])
    for (const name of themes) {
      const palette = workbenchPalette(name)
      for (const key of PALETTE_KEYS) {
        expect(palette[key], `${name}.${key}`).toMatch(/^#[0-9a-f]{6}$/i)
      }
    }
  })

  it('classifies every built-in theme as dark or light', () => {
    expect([...DARK_THEMES, ...LIGHT_THEMES].sort()).toEqual([...themes].sort())
    for (const name of DARK_THEMES) {
      expect(themeKind(name), name).toBe('dark')
      expect(workbenchPalette(name).kind).toBe('dark')
    }
    for (const name of LIGHT_THEMES) {
      expect(themeKind(name), name).toBe('light')
      expect(workbenchPalette(name).kind).toBe('light')
    }
  })

  it('maps every palette role onto scoped workbench and semantic variables', () => {
    const variableNames: Record<string, string> = {
      surface: '--tcode-surface',
      header: '--tcode-header',
      activity: '--tcode-activity',
      sidebar: '--tcode-sidebar',
      tabbar: '--tcode-tabbar',
      tabActive: '--tcode-tab-active',
      editor: '--tcode-editor',
      statusbar: '--tcode-statusbar',
      panel: '--tcode-panel',
      popover: '--tcode-popover',
      border: '--tcode-border',
      text: '--tcode-text',
      textMuted: '--tcode-text-muted',
      inputBg: '--tcode-input-bg',
      inputBorder: '--tcode-input-border',
      hover: '--tcode-hover',
      accent: '--tcode-accent',
      accentText: '--tcode-accent-foreground',
      scrollbar: '--tcode-scrollbar',
      focusRing: '--tcode-focus-ring'
    }
    for (const name of themes) {
      const palette = workbenchPalette(name)
      const style = workbenchStyle(name)
      expect(style.colorScheme, name).toBe(palette.kind)
      expect(style.backgroundColor, name).toBe(palette.surface)
      expect(style.color, name).toBe(palette.text)
      for (const key of PALETTE_KEYS) {
        expect(style[variableNames[key]!], `${name}.${key}`).toBe(palette[key])
      }
      expect(style['--background']).toBe(palette.surface)
      expect(style['--foreground']).toBe(palette.text)
      expect(style['--card']).toBe(palette.panel)
      expect(style['--popover']).toBe(palette.popover)
      expect(style['--muted']).toBe(palette.hover)
      expect(style['--muted-foreground']).toBe(palette.textMuted)
      expect(style['--accent']).toBe(palette.accent)
      expect(style['--accent-foreground']).toBe(palette.accentText)
      expect(style['--border']).toBe(palette.border)
      expect(style['--input']).toBe(palette.inputBorder)
      expect(style['--ring']).toBe(palette.focusRing)
      expect(style['--editor-surface']).toBe(palette.editor)
      expect(style['--worktree-sidebar']).toBe(palette.header)
      expect(style['--tab-bar']).toBe(palette.tabbar)
      expect(style['--tab-active']).toBe(palette.tabActive)
      expect(style['--split-divider']).toBe(palette.scrollbar)
      expect(style['--split-divider-hover']).toBe(palette.focusRing)
    }
  })

  it('applies the matching editor palette and syntax colors', () => {
    for (const name of themes) {
      const palette = workbenchPalette(name)
      const style = editorStyle(name, true)
      expect(style.backgroundColor).toBe(palette.editor)
      expect(style['--editor-surface']).toBe(palette.editor)
      expect(style['--border']).toBe(palette.border)
      expect(style['--ring']).toBe(palette.focusRing)
      expect(style['--syn-keyword']).toMatch(/^#[0-9a-f]{6}$/i)
      expect(style['--syn-string']).toMatch(/^#[0-9a-f]{6}$/i)
      expect(style['--syn-function']).toMatch(/^#[0-9a-f]{6}$/i)
      expect(style.fontVariantLigatures).toBe('normal')
      expect(editorStyle(name, false).fontVariantLigatures).toBe('none')
    }
  })

  it('keeps text readable on every workbench surface', () => {
    for (const name of themes) {
      const palette = workbenchPalette(name)
      expect(
        contrast(palette.text, palette.surface),
        `${name} text/surface`
      ).toBeGreaterThanOrEqual(4.5)
      expect(contrast(palette.text, palette.editor), `${name} text/editor`).toBeGreaterThanOrEqual(
        4.5
      )
      expect(
        contrast(palette.text, palette.sidebar),
        `${name} text/sidebar`
      ).toBeGreaterThanOrEqual(4.5)
      expect(
        contrast(palette.textMuted, palette.surface),
        `${name} muted/surface`
      ).toBeGreaterThanOrEqual(3.5)
      expect(contrast(palette.accentText, palette.accent), `${name} accent`).toBeGreaterThanOrEqual(
        4.5
      )
    }
  })

  it('falls back to app-mode defaults for unknown or removed themes', () => {
    expect(normalizeTheme('unknown', true)).toBe('One Dark Pro')
    expect(normalizeTheme('unknown', false)).toBe('GitHub Light')
    expect(normalizeTheme(null, true)).toBe('One Dark Pro')
    expect(normalizeTheme(undefined, false)).toBe('GitHub Light')
    expect(workbenchStyle('unknown', true)).toEqual(workbenchStyle('One Dark Pro'))
    expect(workbenchStyle('removed', false)).toEqual(workbenchStyle('GitHub Light'))
    expect(themeKind('unknown', false)).toBe('light')
    expect(themeKind('unknown', true)).toBe('dark')
    const dark = editorStyle('unknown', false, true)
    const light = editorStyle('unknown', false, false)
    expect(dark.backgroundColor).toBe(workbenchPalette('One Dark Pro').editor)
    expect(dark['--syn-keyword']).toBe('#c678dd')
    expect(light.backgroundColor).toBe(workbenchPalette('GitHub Light').editor)
    expect(light['--syn-keyword']).toBe('#cf222e')
  })

  it('reads and saves known themes and rejects unknown ones', () => {
    const storage = memoryStorage()
    vi.stubGlobal('localStorage', storage)
    expect(readTheme(true)).toBe('One Dark Pro')
    expect(readTheme(false)).toBe('GitHub Light')
    saveTheme('Tokyo Night')
    expect(readTheme(false)).toBe('Tokyo Night')
    expect(() => saveTheme('unknown')).toThrow()
    storage.setItem('tavro.tcode.scheme', 'removed-theme')
    expect(readTheme(false)).toBe('GitHub Light')
    expect(readTheme(true)).toBe('One Dark Pro')
  })
})
