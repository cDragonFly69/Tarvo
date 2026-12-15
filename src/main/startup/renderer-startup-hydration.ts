/** First renderer startup hydration signal; deferred main-process work waits for it or its fallback timer. */
const listeners = new Set<() => void>()
let hydrated = false

export function isRendererStartupHydrated(): boolean {
  return hydrated
}

export function notifyRendererStartupHydrated(): void {
  if (hydrated) {
    return
  }
  hydrated = true
  const pending = [...listeners]
  listeners.clear()
  for (const listener of pending) {
    try {
      listener()
    } catch (error) {
      console.warn('[startup] a renderer-hydration listener threw', error)
    }
  }
}

export function onRendererStartupHydrated(listener: () => void): () => void {
  if (hydrated) {
    listener()
    return () => {}
  }
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function resetRendererStartupHydratedForTests(): void {
  hydrated = false
  listeners.clear()
}
