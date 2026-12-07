export type SmoothCaretControllerOptions = {
  isDestroyed: () => boolean
  isEnabled: () => boolean
  setAttrIfChanged: (el: Element, key: string, value: string) => void
  runGuardedMut: (fn: () => void) => void
}

export type SmoothCaretController = {
  teardown: () => void
  bumpMetricsEpoch: () => void
  invalidateSelection: () => void
  invalidateLayout: () => void
  sync: (isTyping?: boolean, refresh?: boolean, checkScroll?: boolean) => void
  queue: (isTyping?: boolean, immediate?: boolean, refresh?: boolean, isScroll?: boolean) => void
}

export function createSmoothCaretController(
  options: SmoothCaretControllerOptions
): SmoothCaretController

export function snapDevicePx(value: number, dpr?: number): number
