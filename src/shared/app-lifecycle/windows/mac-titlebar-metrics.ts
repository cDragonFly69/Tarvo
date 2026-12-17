export const MAC_TITLEBAR_HEIGHT = 48
const TRAFFIC_LIGHT_DIAMETER = 12
const TRAFFIC_LIGHT_X = 16

export function trafficLightPosition(zoomFactor: number): { x: number; y: number } {
  // Only the renderer scales. Native buttons keep their size in window DIP.
  return {
    x: TRAFFIC_LIGHT_X,
    y: Math.round((MAC_TITLEBAR_HEIGHT * zoomFactor - TRAFFIC_LIGHT_DIAMETER) / 2)
  }
}
