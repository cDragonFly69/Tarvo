const ROOF_OFFSET = '--queue-roof-height'
const MAX_DROP_MS = 320
const DROP_MS_PER_SQRT_PX = 30
const NEEDS_YOU_SELECTOR = '[data-bot-composer-needs-you]'

/** Move the whole stage so the rig retains its own drag, stack and mini-pet coordinates. */
export function watchNativeChatMascotRoof(
  stage: HTMLElement,
  queue: HTMLElement,
  reducedMotion: boolean,
  land: () => void
): () => void {
  const dock = stage.closest<HTMLElement>('[data-native-chat-dock]')
  let observedNeedsYou: HTMLElement | null = null
  let height = 0
  let drop: Animation | undefined
  const cancel = (): void => {
    if (drop) {
      drop.onfinish = null
      drop.cancel()
      drop = undefined
    }
  }
  const measureRoof = (): { next: number; width: number } => {
    const queueBounds = queue.getBoundingClientRect()
    let next = queueBounds.height
    let width = queueBounds.width
    const needsYou = dock?.querySelector<HTMLElement>(NEEDS_YOU_SELECTOR) ?? null
    if (needsYou) {
      const needsYouBounds = needsYou.getBoundingClientRect()
      if (needsYouBounds.height > 0) {
        const cardBounds = stage.parentElement?.getBoundingClientRect()
        const distanceFromCardTop =
          cardBounds && cardBounds.top > needsYouBounds.top
            ? cardBounds.top - needsYouBounds.top
            : queueBounds.height + needsYouBounds.height
        next = Math.max(next, distanceFromCardTop)
      }
      width = width || needsYouBounds.width
    }
    return { next, width }
  }
  const sync = (): void => {
    const { next, width } = measureRoof()
    if (height === next) {
      return
    }
    // A second removal can arrive mid-flight. Start from the painted feet, not the last target.
    const inFlightBottom = drop && stage.getBoundingClientRect().bottom
    cancel()
    const descent = height - next
    height = next
    stage.style.setProperty(ROOF_OFFSET, `${height}px`)
    if (descent <= 0 || reducedMotion || !width) {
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
  const resize = new ResizeObserver(sync)
  resize.observe(queue)
  const syncObservedNeedsYou = (): void => {
    const current = dock?.querySelector<HTMLElement>(NEEDS_YOU_SELECTOR) ?? null
    if (current !== observedNeedsYou) {
      if (observedNeedsYou) {
        resize.unobserve(observedNeedsYou)
      }
      observedNeedsYou = current
      if (observedNeedsYou) {
        resize.observe(observedNeedsYou)
      }
    }
    sync()
  }
  syncObservedNeedsYou()
  let mutation: MutationObserver | undefined
  if (dock) {
    mutation = new MutationObserver(syncObservedNeedsYou)
    mutation.observe(dock, { childList: true, subtree: true })
  }
  return () => {
    mutation?.disconnect()
    resize.disconnect()
    cancel()
    stage.style.removeProperty(ROOF_OFFSET)
  }
}
