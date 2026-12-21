import { useSyncExternalStore } from 'react'

let open = false
let autoPresentedThisSession = false
const listeners = new Set<() => void>()

function emit(): void {
  for (const listener of listeners) {
    listener()
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function getOpenSnapshot(): boolean {
  return open
}

export function useStartupChangelogCardOpen(): boolean {
  return useSyncExternalStore(subscribe, getOpenSnapshot, getOpenSnapshot)
}

export function openStartupChangelogCard(): void {
  if (!open) {
    open = true
    emit()
  }
}

export function closeStartupChangelogCard(): void {
  if (open) {
    open = false
    emit()
  }
}

export function hasAutoPresentedStartupChangelogThisSession(): boolean {
  return autoPresentedThisSession
}

export function markAutoPresentedStartupChangelogThisSession(): void {
  autoPresentedThisSession = true
}

export function resetStartupChangelogSessionForTests(): void {
  open = false
  autoPresentedThisSession = false
  emit()
}
