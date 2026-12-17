import { describe, expect, it } from 'vitest'
import { MAC_TITLEBAR_HEIGHT, trafficLightPosition } from './mac-titlebar-metrics'
import { UI_ZOOM_MAX, UI_ZOOM_MIN, UI_ZOOM_STEP, uiZoomFactorFromLevel } from './ui-zoom-level'

describe('macOS traffic lights', () => {
  it('centers 12 DIP buttons at launch and throughout the UI zoom range', () => {
    expect(trafficLightPosition(1)).toEqual({ x: 16, y: 18 })
    for (let level = UI_ZOOM_MIN; level <= UI_ZOOM_MAX; level += UI_ZOOM_STEP) {
      const zoom = uiZoomFactorFromLevel(level)
      const { y } = trafficLightPosition(zoom)
      const height = MAC_TITLEBAR_HEIGHT * zoom
      expect(y).toBe(Math.round((height - 12) / 2))
      expect(Math.abs(y + 6 - height / 2)).toBeLessThanOrEqual(0.5)
    }
  })
})
