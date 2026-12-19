import type { TCodeThemeDefinition } from './code-theme-types'

export const LIGHT_THEME_DEFINITIONS: Record<string, TCodeThemeDefinition> = {
  'GitHub Light': {
    kind: 'light',
    syntax: 'ffffff 24292f cf222e 0a3069 8250df 953800 0550ae 57606a 0550ae',
    workbench: {
      surface: '#f6f8fa',
      header: '#f6f8fa',
      activity: '#f6f8fa',
      sidebar: '#f6f8fa',
      tabbar: '#f6f8fa',
      tabActive: '#ffffff',
      editor: '#ffffff',
      statusbar: '#f6f8fa',
      panel: '#ffffff',
      popover: '#ffffff',
      border: '#d0d7de',
      text: '#24292f',
      textMuted: '#57606a',
      inputBg: '#ffffff',
      inputBorder: '#d0d7de',
      hover: '#eaeef2',
      accent: '#ddf4ff',
      accentText: '#0550ae',
      scrollbar: '#8c959f',
      focusRing: '#0969da'
    }
  },
  'Catppuccin Latte': {
    kind: 'light',
    syntax: 'eff1f5 4c4f69 8839ef 407d14 1e66f5 9b6200 d04a10 65677e d20f39',
    workbench: {
      surface: '#e6e9ef',
      header: '#e6e9ef',
      activity: '#dce0e8',
      sidebar: '#e6e9ef',
      tabbar: '#e6e9ef',
      tabActive: '#eff1f5',
      editor: '#eff1f5',
      statusbar: '#e6e9ef',
      panel: '#e6e9ef',
      popover: '#ffffff',
      border: '#ccd0da',
      text: '#4c4f69',
      textMuted: '#5c5f77',
      inputBg: '#ffffff',
      inputBorder: '#bcc0cc',
      hover: '#dce0e8',
      accent: '#ccd0da',
      accentText: '#363a4f',
      scrollbar: '#9ca0b0',
      focusRing: '#1e66f5'
    }
  },
  'Solarized Light': {
    kind: 'light',
    syntax: 'fdf6e3 586e75 657700 147c75 126da5 936d00 b72b70 657b83 b64116',
    workbench: {
      surface: '#eee8d5',
      header: '#eee8d5',
      activity: '#e6dfc9',
      sidebar: '#eee8d5',
      tabbar: '#eee8d5',
      tabActive: '#fdf6e3',
      editor: '#fdf6e3',
      statusbar: '#eee8d5',
      panel: '#fdf6e3',
      popover: '#fdf6e3',
      border: '#d9d2bd',
      text: '#4f636a',
      textMuted: '#556970',
      inputBg: '#fdf6e3',
      inputBorder: '#ccc4ac',
      hover: '#e6dfc9',
      accent: '#dfd8c3',
      accentText: '#073642',
      scrollbar: '#93a1a1',
      focusRing: '#126da5'
    }
  }
}
