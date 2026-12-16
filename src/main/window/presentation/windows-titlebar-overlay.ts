import { WINDOWS_TITLEBAR_HEIGHT } from '../../../shared/app-lifecycle/windows/windows-titlebar-metrics'

export type WindowsTitleBarOverlay = {
  color: string
  symbolColor: string
  height: number
}

// Match the built-in --worktree-sidebar surface and foreground so native caption glyphs keep strong contrast.
export const WINDOWS_TITLEBAR_OVERLAY_PALETTE = {
  light: { color: '#f5f5f5', symbolColor: '#0a0a0a' },
  dark: { color: '#141419', symbolColor: '#f2f2f7' }
} as const

export function resolveWindowsTitleBarOverlay(useDarkColors: boolean): WindowsTitleBarOverlay {
  const palette = useDarkColors
    ? WINDOWS_TITLEBAR_OVERLAY_PALETTE.dark
    : WINDOWS_TITLEBAR_OVERLAY_PALETTE.light
  return { ...palette, height: WINDOWS_TITLEBAR_HEIGHT }
}
