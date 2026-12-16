import { describe, expect, it } from 'vitest'
import { WINDOWS_TITLEBAR_HEIGHT } from '../../../shared/app-lifecycle/windows/windows-titlebar-metrics'
import { resolveWindowsTitleBarOverlay } from './windows-titlebar-overlay'

function channelLuminance(hex: string, offset: number): number {
  const channel = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255
  return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
}

function contrastRatio(foreground: string, background: string): number {
  const luminance = (hex: string): number =>
    0.2126 * channelLuminance(hex, 1) +
    0.7152 * channelLuminance(hex, 3) +
    0.0722 * channelLuminance(hex, 5)
  const [lighter, darker] = [luminance(foreground), luminance(background)].sort((a, b) => b - a)
  return (lighter + 0.05) / (darker + 0.05)
}

describe('Windows native titleBarOverlay', () => {
  it('matches the 34px renderer titlebar row', () => {
    expect(WINDOWS_TITLEBAR_HEIGHT).toBe(34)
    expect(resolveWindowsTitleBarOverlay(false).height).toBe(34)
    expect(resolveWindowsTitleBarOverlay(true).height).toBe(34)
  })

  it('switches caption surface and glyph colors with the theme while keeping strong contrast', () => {
    const light = resolveWindowsTitleBarOverlay(false)
    const dark = resolveWindowsTitleBarOverlay(true)
    expect(light).toEqual({ color: '#f5f5f5', symbolColor: '#0a0a0a', height: 34 })
    expect(dark).toEqual({ color: '#141419', symbolColor: '#f2f2f7', height: 34 })
    expect(contrastRatio(light.symbolColor, light.color)).toBeGreaterThanOrEqual(7)
    expect(contrastRatio(dark.symbolColor, dark.color)).toBeGreaterThanOrEqual(7)
  })
})
