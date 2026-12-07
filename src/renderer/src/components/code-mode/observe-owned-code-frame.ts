import type { RefObject } from 'react'
import { useCodeMode } from './code-project-session'

export function observeOwnedCodeFrame(
  frame: RefObject<HTMLIFrameElement | null>,
  sessionId: string,
  url: string,
  channel: string,
  listener: (event: MessageEvent) => void
): () => void {
  const origin = new URL(url, location.href).origin
  const publishVisibility = (visible: boolean): void => {
    frame.current?.contentWindow?.postMessage(
      { channel, sessionId, action: 'setVisible', visible },
      origin
    )
  }
  const receive = (event: MessageEvent): void => {
    const state = useCodeMode.getState()
    const element = frame.current
    if (
      !element?.contentWindow ||
      event.source !== element.contentWindow ||
      event.origin !== origin ||
      event.data?.channel !== channel ||
      event.data?.sessionId !== sessionId ||
      state.session?.id !== sessionId
    ) {
      return
    }
    if (event.data.action === 'observerReady') {
      publishVisibility(state.visible)
    } else if (state.visible) {
      listener(event)
    }
  }
  window.addEventListener('message', receive)
  const stop = useCodeMode.subscribe((state, previous) => {
    if (state.visible !== previous.visible || state.session?.id !== previous.session?.id) {
      publishVisibility(state.visible && state.session?.id === sessionId)
    }
  })
  const state = useCodeMode.getState()
  publishVisibility(state.visible && state.session?.id === sessionId)
  return () => {
    stop()
    publishVisibility(false)
    window.removeEventListener('message', receive)
  }
}
