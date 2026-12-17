import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { buildAppFontFamily } from './app-font-family'

describe('buildAppFontFamily', () => {
  it('maps empty and legacy defaults to the T3 Code system-first stack and preserves custom fonts', () => {
    const systemStack =
      '"SF Pro Text", -apple-system, BlinkMacSystemFont, "Inter Variable", "PingFang SC", "Hiragino Sans GB", "Segoe UI", system-ui, sans-serif'
    expect(buildAppFontFamily('')).toBe(systemStack)
    expect(buildAppFontFamily('DM Sans')).toBe(systemStack)
    expect(buildAppFontFamily('Geist')).toBe(systemStack)
    expect(buildAppFontFamily('system-ui')).toBe(systemStack)
    expect(buildAppFontFamily('segoe ui')).toBe(
      '"segoe ui", "SF Pro Text", -apple-system, BlinkMacSystemFont, "Inter Variable", "PingFang SC", "Hiragino Sans GB", system-ui, sans-serif'
    )
  })
})

describe('global typography scale regression guard', () => {
  it('does not re-introduce sub-10px text tokens or shrink toast titles while keeping 1.75 lucide stroke', () => {
    const mainCss = readFileSync(resolve(__dirname, '../../assets/main.css'), 'utf8')
    expect(mainCss).not.toContain('--text-4xs')
    expect(mainCss).not.toContain('--text-5xs')
    expect(mainCss).toContain(":where(svg.lucide[stroke-width='2'])")
    expect(mainCss).toContain('stroke-width: 1.75;')
    expect(mainCss).toContain('@apply text-sm font-medium text-foreground;')
  })
})
