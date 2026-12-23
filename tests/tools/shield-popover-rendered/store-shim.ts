// Minimal reactive store for the shield fixture: the real app store pulls the whole app graph.
import { useSyncExternalStore } from 'react'

type State = {
  rightSidebarOpen: boolean
  rightSidebarTab: string
  setRightSidebarTab: (tab: string) => void
  setRightSidebarOpen: (open: boolean) => void
}
const listeners = new Set<() => void>()
let state: State = {
  rightSidebarOpen: false,
  rightSidebarTab: 'explorer',
  setRightSidebarTab(tab) {
    state = { ...state, rightSidebarTab: tab }
    listeners.forEach((l) => l())
  },
  setRightSidebarOpen(open) {
    state = { ...state, rightSidebarOpen: open }
    listeners.forEach((l) => l())
  }
}
const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
export function useAppStore<T>(selector: (s: State) => T): T {
  return selector(
    useSyncExternalStore(
      subscribe,
      () => state,
      () => state
    )
  )
}
