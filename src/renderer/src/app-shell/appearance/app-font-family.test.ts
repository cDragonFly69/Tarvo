import { describe, expect, it } from 'vitest'
import { buildAppFontFamily } from './app-font-family'

describe('buildAppFontFamily', () => {
  it('maps empty and legacy defaults to the T3 Code system-first stack and preserves custom fonts', () => {
    const systemStack =
      '-apple-system, BlinkMacSystemFont, "Inter Variable", "Segoe UI", system-ui, sans-serif'
    expect(buildAppFontFamily('')).toBe(systemStack)
    expect(buildAppFontFamily('DM Sans')).toBe(systemStack)
    expect(buildAppFontFamily('Geist')).toBe(systemStack)
    expect(buildAppFontFamily('system-ui')).toBe(systemStack)
    expect(buildAppFontFamily('segoe ui')).toBe(
      '"segoe ui", -apple-system, BlinkMacSystemFont, "Inter Variable", system-ui, sans-serif'
    )
  })
})
