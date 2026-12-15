import { useEffect } from 'react'

let inputReadySignalled = false

function isTypingInputTarget(target: EventTarget | null): target is HTMLElement {
  if (!(target instanceof HTMLElement)) {
    return false
  }
  if (target instanceof HTMLTextAreaElement) {
    return true
  }
  if (target instanceof HTMLInputElement) {
    return !['button', 'checkbox', 'radio', 'submit', 'reset', 'file'].includes(target.type)
  }
  return (
    target.isContentEditable || target.matches('[contenteditable=""], [contenteditable="true"]')
  )
}

/** Sends a lightweight main-process signal the first time the primary input takes focus. */
export function notifyRendererInputReadyOnce(): void {
  if (inputReadySignalled) {
    return
  }
  const notify = window.api?.app?.rendererInputReady
  if (!notify) {
    return
  }
  inputReadySignalled = true
  void notify().catch(() => {
    inputReadySignalled = false
  })
}

export function useRendererInputReadySignal(): void {
  useEffect(() => {
    const onFocus = (event: FocusEvent): void => {
      if (!isTypingInputTarget(event.target)) {
        return
      }
      notifyRendererInputReadyOnce()
      document.removeEventListener('focusin', onFocus, true)
    }
    document.addEventListener('focusin', onFocus, true)
    return () => {
      document.removeEventListener('focusin', onFocus, true)
    }
  }, [])
}
