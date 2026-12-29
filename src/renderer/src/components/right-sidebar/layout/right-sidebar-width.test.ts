import { describe, expect, it } from 'vitest'
import {
  RIGHT_SIDEBAR_DEFAULT_WIDTH,
  RIGHT_SIDEBAR_MIN_WIDTH,
  clampRightSidebarPanelWidth
} from './right-sidebar-width'

describe('right sidebar width', () => {
  it('uses a unified 360px default width and 300px minimum without capping an explicit drag', () => {
    expect(RIGHT_SIDEBAR_DEFAULT_WIDTH).toBe(360)
    expect(RIGHT_SIDEBAR_MIN_WIDTH).toBe(300)
    expect(clampRightSidebarPanelWidth(RIGHT_SIDEBAR_DEFAULT_WIDTH, 1409, 0)).toBe(360)
    expect(clampRightSidebarPanelWidth(728, 1409, 0)).toBe(728)
  })

  it('clamps below minimum to 300px and caps to available space on narrow windows', () => {
    expect(clampRightSidebarPanelWidth(240, 1409, 0)).toBe(300)
    expect(clampRightSidebarPanelWidth(420, 760, 40)).toBe(360)
    expect(clampRightSidebarPanelWidth(420, 680, 40)).toBe(300)
  })
})
