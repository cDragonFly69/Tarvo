import type { NetworkRouteMode } from '../../../../../../shared/security/network-monitor-types'
import { activityOf } from './network-monitor-presentation'

const SVG_WIDTH = 68
const SVG_HEIGHT = 16
const BASELINE_Y = 11.5
const MAX_PEAK_AMPLITUDE = 9.5
const MAX_DIP_AMPLITUDE = 2.5

function strokeColorFor(routeMode: NetworkRouteMode): string {
  if (routeMode === 'proxied') {
    return '#2f9e66'
  }
  if (routeMode === 'self-ip') {
    return '#c8843c'
  }
  if (routeMode === 'direct') {
    return '#8b95a5'
  }
  return '#cbd5e1'
}

/**
 * Builds an SVG oscilloscope polyline path: newest activity sits on the left with sharp
 * up/down spikes and trails off into a clean flat baseline to the right (Muyu 2.2.0 style).
 */
export function buildOscilloscopePoints(
  buckets: readonly number[] | undefined,
  routeMode: NetworkRouteMode
): string {
  const slots = activityOf(buckets)
  if (routeMode === 'idle') {
    return `0,${BASELINE_Y} ${SVG_WIDTH},${BASELINE_Y}`
  }
  // Reverse so the most recent bucket renders on the left like Muyu's live waveform.
  const ordered = slots.toReversed()
  const count = ordered.length
  const step = SVG_WIDTH / count
  const points: string[] = [`0,${BASELINE_Y}`]

  for (let index = 0; index < count; index += 1) {
    const raw = ordered[index] ?? 0
    const value = Number.isFinite(raw) ? Math.max(0, Math.min(1, raw)) : 0
    const xStart = index * step
    const xEnd = (index + 1) * step
    if (value <= 0.02) {
      points.push(`${xEnd.toFixed(1)},${BASELINE_Y}`)
      continue
    }
    const peakY = Math.max(1.2, BASELINE_Y - (2.2 + value * (MAX_PEAK_AMPLITUDE - 2.2)))
    const dipY = Math.min(SVG_HEIGHT - 1, BASELINE_Y + 0.8 + value * (MAX_DIP_AMPLITUDE - 0.8))
    const xRise = xStart + step * 0.22
    const xPeak = xStart + step * 0.44
    const xDip = xStart + step * 0.68
    const xSettle = xStart + step * 0.88
    points.push(
      `${xRise.toFixed(1)},${BASELINE_Y}`,
      `${xPeak.toFixed(1)},${peakY.toFixed(1)}`,
      `${xDip.toFixed(1)},${dipY.toFixed(1)}`,
      `${xSettle.toFixed(1)},${BASELINE_Y}`,
      `${xEnd.toFixed(1)},${BASELINE_Y}`
    )
  }

  return points.join(' ')
}

export function NetworkActivitySparkline({
  buckets,
  routeMode,
  label
}: {
  buckets: readonly number[] | undefined
  routeMode: NetworkRouteMode
  label: string
}): React.JSX.Element {
  const points = buildOscilloscopePoints(buckets, routeMode)
  const stroke = strokeColorFor(routeMode)
  return (
    <svg
      width={SVG_WIDTH}
      height={SVG_HEIGHT}
      viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
      role="img"
      aria-label={label}
      data-network-sparkline=""
      data-route-mode={routeMode}
      className="h-4 w-[68px] shrink-0 overflow-visible"
    >
      <polyline
        fill="none"
        stroke={stroke}
        strokeWidth={1.25}
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity={routeMode === 'idle' ? 0.45 : 0.92}
        points={points}
      />
    </svg>
  )
}
