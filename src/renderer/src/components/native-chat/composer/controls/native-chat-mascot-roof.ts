const ROOF_OFFSET = '--queue-roof-height'
const MAX_DROP_MS = 320
const DROP_MS_PER_SQRT_PX = 30

/** Move the whole stage so the rig retains its own drag, stack and mini-pet coordinates. */
export function watchNativeChatMascotRoof(
  stage: HTMLElement,
  queue: HTMLElement,
  reducedMotion: boolean,
  land: () => void
): () => void {
  let height = 0
  let drop: Animation | undefined
  const cancel = (): void => {
    if (drop) {
      drop.onfinish = null
      drop.cancel()
      drop = undefined
    }
  }
  const sync = (): void => {
    const bounds = queue.getBoundingClientRect()
    const next = bounds.height
    if (height === next) {
      return
    }
    // A second removal can arrive mid-flight. Start from the painted feet, not the last target.
    const inFlightBottom = drop && stage.getBoundingClientRect().bottom
    cancel()
    const descent = height - next
    height = next
    stage.style.setProperty(ROOF_OFFSET, `${height}px`)
    if (descent <= 0 || reducedMotion || !bounds.width) {
      return
    }
    const distance =
      inFlightBottom === undefined ? descent : stage.getBoundingClientRect().bottom - inFlightBottom
    if (distance <= 0) {
      return
    }
    drop = stage.animate(
      [{ transform: `translateY(${-distance}px)` }, { transform: 'translateY(0)' }],
      {
        duration: Math.min(MAX_DROP_MS, DROP_MS_PER_SQRT_PX * Math.sqrt(distance)),
        easing: 'ease-in'
      }
    )
    drop.onfinish = () => {
      drop = undefined
      land()
    }
  }
  sync()
  const resize = new ResizeObserver(sync)
  resize.observe(queue)
  return () => {
    resize.disconnect()
    cancel()
    stage.style.removeProperty(ROOF_OFFSET)
  }
}
