import { useSyncExternalStore } from 'react'
import {
  isDocumentVisibilityProvenStale,
  registerStaleDocumentVisibilityRecovery
} from '@/components/terminal-pane/viewport/visibility/stale-document-visibility'

// Main reports focused+visible+not-minimized; DOM focus alone cannot see minimized or occluded windows.
type EngagementSnapshot = {
  active: boolean
  visible: boolean
  engaged: boolean
}

const INACTIVE_ATTRIBUTE = 'data-window-inactive'
// Obsidian Prism's mascot rig watches this root attribute to park its heartbeat and canvas theater.
const MASCOT_WIN_BLUR_ATTRIBUTE = 'data-ag-cs-win-blur'

let authoritativeActivity = false
let active = true
let visible = true
let installed = false
let cleanupActivity: (() => void) | null = null
let focusCheckToken = 0
const listeners = new Set<() => void>()
let snapshot: EngagementSnapshot = { active: true, visible: true, engaged: true }

function readDocumentVisible(): boolean {
  if (typeof document === 'undefined' || document.visibilityState === undefined) {
    return true
  }
  return document.visibilityState === 'visible' || isDocumentVisibilityProvenStale()
}

// Without main's activity channel, DOM blur can mean focus moved into an embedded iframe, not away from the app.
function isFocusWithinDocument(): boolean {
  if (typeof document === 'undefined') {
    return true
  }
  if (typeof document.hasFocus === 'function') {
    return document.hasFocus()
  }
  const activeElement = document.activeElement
  return (
    activeElement === null ||
    activeElement === document.body ||
    activeElement === document.documentElement ||
    activeElement.tagName === 'IFRAME'
  )
}

function publish(nextActive = active, nextVisible = readDocumentVisible()): void {
  const engaged = nextActive && nextVisible
  if (
    nextActive === snapshot.active &&
    nextVisible === snapshot.visible &&
    engaged === snapshot.engaged
  ) {
    return
  }
  active = nextActive
  visible = nextVisible
  snapshot = { active: nextActive, visible: nextVisible, engaged }
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.toggleAttribute(INACTIVE_ATTRIBUTE, !engaged)
    document.documentElement.toggleAttribute(MASCOT_WIN_BLUR_ATTRIBUTE, !engaged)
  }
  for (const listener of listeners) {
    listener()
  }
}

function install(): void {
  if (installed || typeof window === 'undefined') {
    return
  }
  installed = true
  publish(active, readDocumentVisible())

  const onVisibilityChange = (): void => publish()
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('visibilitychange', onVisibilityChange)
  }
  const unregisterStaleRecovery = registerStaleDocumentVisibilityRecovery(() => publish())

  const onFocus = (): void => {
    if (!authoritativeActivity) {
      focusCheckToken += 1
      publish(true)
    }
  }
  const onBlur = (): void => {
    if (authoritativeActivity) {
      return
    }
    const token = ++focusCheckToken
    queueMicrotask(() => {
      if (token === focusCheckToken && !authoritativeActivity && !isFocusWithinDocument()) {
        publish(false)
      }
    })
  }
  if (typeof window.addEventListener === 'function') {
    window.addEventListener('focus', onFocus)
    window.addEventListener('blur', onBlur)
  }

  const ui = window.api?.ui
  let unsubscribeIpc: (() => void) | undefined
  let disposed = false
  if (typeof ui?.onWindowActiveChanged === 'function' && typeof ui?.isWindowActive === 'function') {
    unsubscribeIpc = ui.onWindowActiveChanged((value) => {
      if (!disposed) {
        authoritativeActivity = true
        publish(value)
      }
    })
    void ui
      .isWindowActive()
      .then((value) => {
        // An event may have arrived while the initial query was in flight; it is newer.
        if (!disposed && !authoritativeActivity) {
          authoritativeActivity = true
          publish(value)
        }
      })
      .catch(() => {})
  }

  cleanupActivity = () => {
    disposed = true
    focusCheckToken += 1
    if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
    if (typeof window.removeEventListener === 'function') {
      window.removeEventListener('focus', onFocus)
      window.removeEventListener('blur', onBlur)
    }
    unregisterStaleRecovery()
    unsubscribeIpc?.()
  }
}

function ensureInstalled(): void {
  if (!installed) {
    install()
  }
}

export function installWindowEngagement(): () => void {
  ensureInstalled()
  return () => {
    if (!installed) {
      return
    }
    cleanupActivity?.()
    cleanupActivity = null
    installed = false
    authoritativeActivity = false
    active = true
    visible = readDocumentVisible()
    snapshot = { active: true, visible, engaged: visible }
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.removeAttribute(INACTIVE_ATTRIBUTE)
      document.documentElement.removeAttribute(MASCOT_WIN_BLUR_ATTRIBUTE)
    }
  }
}

export function subscribeWindowEngaged(listener: () => void): () => void {
  ensureInstalled()
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function getWindowEngaged(): boolean {
  return snapshot.engaged
}

export function getWindowPresentationSnapshot(): EngagementSnapshot {
  return snapshot
}

export function useWindowEngaged(): boolean {
  return useSyncExternalStore(subscribeWindowEngaged, getWindowEngaged, getWindowEngaged)
}

function getWindowVisible(): boolean {
  return snapshot.visible
}

/** Document visibility only: stays true while the window is visible but unfocused. */
export function useWindowVisible(): boolean {
  return useSyncExternalStore(subscribeWindowEngaged, getWindowVisible, getWindowVisible)
}
