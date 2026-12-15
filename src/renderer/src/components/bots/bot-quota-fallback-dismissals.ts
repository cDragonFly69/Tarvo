// Session-scoped "Not now" dismissals for quota fallback cards, shared by every Needs-you count.
import { useCallback, useMemo, useSyncExternalStore } from 'react'

const dismissedByBot = new Map<string, Set<string>>()
const listeners = new Set<() => void>()

function emit(): void {
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function dismissBotQuotaFallback(botKey: string, blockId: string): void {
  const current = dismissedByBot.get(botKey) ?? new Set<string>()
  if (current.has(blockId)) {
    return
  }
  current.add(blockId)
  dismissedByBot.set(botKey, current)
  emit()
}

export function resetBotQuotaFallbackDismissals(): void {
  dismissedByBot.clear()
  emit()
}

export function useDismissedBotQuotaFallbacks(botKey: string | null): ReadonlySet<string> {
  const read = useCallback(
    () => (botKey ? JSON.stringify([...(dismissedByBot.get(botKey) ?? [])].sort()) : '[]'),
    [botKey]
  )
  const key = useSyncExternalStore(subscribe, read, read)
  return useMemo(() => new Set<string>(JSON.parse(key) as string[]), [key])
}
