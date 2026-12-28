import { useEffect, useRef } from 'react'
import {
  mountThinkingOrb,
  type ThinkingOrbController,
  type ThinkingOrbOptions
} from './thinking-orbs-engine'

export function ThinkingOrb({
  state,
  variant,
  size = 20,
  speed = 1,
  paused = false,
  label,
  shape,
  render,
  density,
  dotSize = 1,
  tilt,
  direction,
  className
}: ThinkingOrbOptions & { paused?: boolean; className?: string }): React.JSX.Element {
  const ref = useRef<SVGSVGElement>(null)
  const orb = useRef<ThinkingOrbController | null>(null)

  useEffect(() => {
    const svg = ref.current
    if (!svg) {
      return
    }
    const controller = mountThinkingOrb(svg, {
      state,
      variant,
      size,
      speed,
      label,
      shape,
      render,
      density,
      dotSize,
      tilt,
      direction
    })
    orb.current = controller
    return () => {
      controller.destroy()
      if (orb.current === controller) {
        orb.current = null
      }
    }
  }, [state, variant, size, speed, label, shape, render, density, dotSize, tilt, direction])

  useEffect(() => {
    if (paused) {
      orb.current?.pause()
    } else {
      orb.current?.play()
    }
  }, [paused, state, variant, size, speed, label, shape, render, density, dotSize, tilt, direction])

  const a11y = label ? { role: 'img' as const, 'aria-label': label } : { 'aria-hidden': true }
  return (
    <svg
      ref={ref}
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      fill="currentColor"
      className={className}
      {...a11y}
    />
  )
}
