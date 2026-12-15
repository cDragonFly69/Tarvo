import { useEffect, useState } from 'react'
import { findPrimaryTypingInput } from '@/startup/startup-time-to-type-readiness'
import { notifyRendererInputReadyOnce } from '@/startup/use-renderer-input-ready-signal'

/** Safety bound in case the active surface never exposes a focusable typing input. */
export const STARTUP_INPUT_PRIORITY_FALLBACK_MS = 2_000

/** Keeps hidden sibling terminal panes unmounted until the active input can accept typing or the fallback fires. */
export function useStartupInputPriorityHold(
  gateOpen: boolean,
  activeTabType: string | null
): boolean {
  const [held, setHeld] = useState(true)
  useEffect(() => {
    if (!gateOpen || !held) {
      return
    }
    let released = false
    const release = (): void => {
      if (released) {
        return
      }
      released = true
      setHeld(false)
    }
    const check = (): boolean => {
      if (!findPrimaryTypingInput(document, activeTabType)) {
        return false
      }
      notifyRendererInputReadyOnce()
      release()
      return true
    }
    if (check()) {
      return
    }
    const observer = new MutationObserver(() => {
      check()
    })
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['inert', 'disabled', 'contenteditable', 'aria-hidden']
    })
    document.addEventListener('focusin', check, true)
    const interval = window.setInterval(check, 50)
    const fallback = window.setTimeout(release, STARTUP_INPUT_PRIORITY_FALLBACK_MS)
    return () => {
      released = true
      observer.disconnect()
      document.removeEventListener('focusin', check, true)
      window.clearInterval(interval)
      window.clearTimeout(fallback)
    }
  }, [activeTabType, gateOpen, held])
  return held
}
