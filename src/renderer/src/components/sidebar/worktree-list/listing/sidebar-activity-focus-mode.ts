import { create } from 'zustand'
import type { SidebarActivityFocusMode } from './sidebar-activity-focus-filter'

type FocusModeState = {
  mode: SidebarActivityFocusMode
  setMode: (mode: SidebarActivityFocusMode) => void
}

/** Which conversations the project list shows; the list and the filter menu both set it. */
export const useSidebarActivityFocusMode = create<FocusModeState>((set) => ({
  mode: 'all',
  setMode: (mode) => set({ mode })
}))
