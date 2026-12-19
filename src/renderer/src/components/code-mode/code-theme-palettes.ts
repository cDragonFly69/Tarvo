import type { CSSProperties } from 'react'
import { DARK_THEME_DEFINITIONS } from './code-theme-palettes-dark'
import { LIGHT_THEME_DEFINITIONS } from './code-theme-palettes-light'
import type {
  TCodeThemeDefinition,
  TCodeThemeKind,
  TCodeWorkbenchPalette
} from './code-theme-types'

export type { TCodeThemeKind, TCodeWorkbenchPalette } from './code-theme-types'

const DEFAULT_DARK_THEME = 'One Dark Pro'
const DEFAULT_LIGHT_THEME = 'GitHub Light'
const THEME_ORDER = [
  'One Dark Pro',
  'GitHub Dark',
  'GitHub Light',
  'Tokyo Night',
  'Dracula',
  'Catppuccin Mocha',
  'Catppuccin Latte',
  'Nord',
  'Solarized Dark',
  'Solarized Light'
]
const THEME_DEFINITIONS: Record<string, TCodeThemeDefinition> = {
  ...DARK_THEME_DEFINITIONS,
  ...LIGHT_THEME_DEFINITIONS
}

export const themes = THEME_ORDER

export type TCodeWorkbenchStyle = CSSProperties &
  Record<`--${string}`, string> & { colorScheme: TCodeThemeKind }

export function isKnownTheme(name: string): boolean {
  return Object.hasOwn(THEME_DEFINITIONS, name)
}

/** Unknown or removed schemes fall back to the app-mode default instead of a blank workbench. */
export function normalizeTheme(name: string | null | undefined, dark = true): string {
  return typeof name === 'string' && isKnownTheme(name)
    ? name
    : dark
      ? DEFAULT_DARK_THEME
      : DEFAULT_LIGHT_THEME
}

export function themeDefinition(name: string, dark = true): TCodeThemeDefinition {
  return THEME_DEFINITIONS[normalizeTheme(name, dark)]!
}

export function workbenchPalette(name: string, dark = true): TCodeWorkbenchPalette {
  const definition = themeDefinition(name, dark)
  return { kind: definition.kind, ...definition.workbench }
}

export function themeKind(name: string, dark = true): TCodeThemeKind {
  return workbenchPalette(name, dark).kind
}

/** Scoped variables for the TCode root; never written to :root, so Tavro chat keeps its theme. */
export function workbenchStyle(name: string, dark = true): TCodeWorkbenchStyle {
  const palette = workbenchPalette(name, dark)
  const destructive = palette.kind === 'dark' ? '#ff6568' : '#e40014'
  const destructiveForeground = palette.kind === 'dark' ? '#450a0a' : '#ffffff'
  return {
    colorScheme: palette.kind,
    backgroundColor: palette.surface,
    color: palette.text,
    '--tcode-surface': palette.surface,
    '--tcode-header': palette.header,
    '--tcode-activity': palette.activity,
    '--tcode-sidebar': palette.sidebar,
    '--tcode-tabbar': palette.tabbar,
    '--tcode-tab-active': palette.tabActive,
    '--tcode-editor': palette.editor,
    '--tcode-statusbar': palette.statusbar,
    '--tcode-panel': palette.panel,
    '--tcode-popover': palette.popover,
    '--tcode-border': palette.border,
    '--tcode-text': palette.text,
    '--tcode-text-muted': palette.textMuted,
    '--tcode-input-bg': palette.inputBg,
    '--tcode-input-border': palette.inputBorder,
    '--tcode-hover': palette.hover,
    '--tcode-accent': palette.accent,
    '--tcode-accent-foreground': palette.accentText,
    '--tcode-scrollbar': palette.scrollbar,
    '--tcode-focus-ring': palette.focusRing,
    '--background': palette.surface,
    '--foreground': palette.text,
    '--card': palette.panel,
    '--card-foreground': palette.text,
    '--popover': palette.popover,
    '--popover-foreground': palette.text,
    '--primary': palette.text,
    '--primary-foreground': palette.editor,
    '--secondary': palette.hover,
    '--secondary-foreground': palette.text,
    '--muted': palette.hover,
    '--muted-foreground': palette.textMuted,
    '--accent': palette.accent,
    '--accent-foreground': palette.accentText,
    '--border': palette.border,
    '--input': palette.inputBorder,
    '--ring': palette.focusRing,
    '--destructive': destructive,
    '--destructive-foreground': destructiveForeground,
    '--editor-surface': palette.editor,
    '--worktree-sidebar': palette.header,
    '--worktree-sidebar-foreground': palette.text,
    '--worktree-sidebar-accent': palette.hover,
    '--worktree-sidebar-accent-foreground': palette.text,
    '--worktree-sidebar-border': palette.border,
    '--worktree-sidebar-section-divider': palette.border,
    '--worktree-sidebar-ring': palette.focusRing,
    '--sidebar': palette.sidebar,
    '--sidebar-foreground': palette.text,
    '--sidebar-primary': palette.text,
    '--sidebar-primary-foreground': palette.editor,
    '--sidebar-accent': palette.hover,
    '--sidebar-accent-foreground': palette.text,
    '--sidebar-border': palette.border,
    '--sidebar-ring': palette.focusRing,
    '--floating-surface': palette.popover,
    '--dialog-surface': palette.popover,
    '--tab-bar': palette.tabbar,
    '--tab-active': palette.tabActive,
    '--tab-inactive': palette.tabbar,
    '--split-divider': palette.scrollbar,
    '--split-divider-hover': palette.focusRing
  }
}
