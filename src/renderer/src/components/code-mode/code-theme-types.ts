export type TCodeThemeKind = 'dark' | 'light'

export type TCodeWorkbenchPalette = {
  kind: TCodeThemeKind
  surface: string
  header: string
  activity: string
  sidebar: string
  tabbar: string
  tabActive: string
  editor: string
  statusbar: string
  panel: string
  popover: string
  border: string
  text: string
  textMuted: string
  inputBg: string
  inputBorder: string
  hover: string
  accent: string
  accentText: string
  scrollbar: string
  focusRing: string
}

export type TCodeThemeDefinition = {
  kind: TCodeThemeKind
  /** background foreground keyword string function type number comment property */
  syntax: string
  workbench: Omit<TCodeWorkbenchPalette, 'kind'>
}
