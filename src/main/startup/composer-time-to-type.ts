/** First primary-input-ready signal from the renderer; noncritical startup work may run after it. */
const listeners = new Set<() => void>()
let reached = false

export function isComposerTimeToTypeReached(): boolean {
  return reached
}

export function notifyComposerTimeToTypeReached(): void {
  if (reached) {
    return
  }
  reached = true
  const pending = [...listeners]
  listeners.clear()
  for (const listener of pending) {
    try {
      listener()
    } catch (error) {
      console.warn('[startup] a composer-time-to-type listener threw', error)
    }
  }
}

export function onComposerTimeToTypeReached(listener: () => void): () => void {
  if (reached) {
    listener()
    return () => {}
  }
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function resetComposerTimeToTypeForTests(): void {
  reached = false
  listeners.clear()
}
