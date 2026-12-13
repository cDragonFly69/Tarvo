import { describe, expect, it } from 'vitest'
import { buildAppFontFamily } from './app-font-family'

describe('buildAppFontFamily', () => {
  it('leaves a keyword bare and lists each fallback the setting does not name', () => {
    expect(buildAppFontFamily('')).toBe(
      '-apple-system, BlinkMacSystemFont, "Inter Variable", "Segoe UI", system-ui, sans-serif'
    )
    expect(buildAppFontFamily('segoe ui')).toBe(
      '"segoe ui", -apple-system, BlinkMacSystemFont, "Inter Variable", system-ui, sans-serif'
    )
    expect(buildAppFontFamily('system-ui')).toBe(
      'system-ui, -apple-system, BlinkMacSystemFont, "Inter Variable", "Segoe UI", sans-serif'
    )
  })
})
