import { describe, expect, it } from 'vitest'
import { clampRightSidebarPanelWidth, getDefaultNetworkPanelWidth } from './right-sidebar-width'

describe('network sidebar width', () => {
  it('keeps the initial panel compact without capping an explicit drag', () => {
    expect(getDefaultNetworkPanelWidth(1409, 0)).toBe(360)
    expect(getDefaultNetworkPanelWidth(null, 0)).toBe(360)
    expect(clampRightSidebarPanelWidth(728, 1409, 0)).toBe(728)
  })

  it('budgets a third of a narrow window including the activity strip down to the panel minimum', () => {
    expect(getDefaultNetworkPanelWidth(1020, 0)).toBe(340)
    expect(getDefaultNetworkPanelWidth(1080, 40)).toBe(320)
    expect(getDefaultNetworkPanelWidth(900, 40)).toBe(300)
  })
})
