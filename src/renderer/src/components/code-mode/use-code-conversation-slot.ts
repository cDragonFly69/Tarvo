import { useEffect, useState, type RefObject } from 'react'
import {
  CODE_CONVERSATION_SLOT_CHANNEL,
  parseCodeConversationSlot,
  type CodeConversationSlot
} from '../../../../shared/code-workbench/code-conversation-slot'
import { useCodeMode } from './code-project-session'
import { observeOwnedCodeFrame } from './observe-owned-code-frame'

export function useCodeConversationSlot(
  frame: RefObject<HTMLIFrameElement | null>,
  sessionId: string,
  url: string | null
): CodeConversationSlot | null {
  const [current, setCurrent] = useState<{ url: string; slot: CodeConversationSlot } | null>(null)
  useEffect(() => {
    if (!url) {
      return
    }
    const origin = new URL(url, location.href).origin
    let resizing = false
    const stopObserving = observeOwnedCodeFrame(
      frame,
      sessionId,
      url,
      CODE_CONVERSATION_SLOT_CHANNEL,
      (event) => {
        const element = frame.current
        if (!element) {
          return
        }
        const slot = parseCodeConversationSlot(event.data.slot, {
          width: element.clientWidth,
          height: element.clientHeight
        })
        resizing = !!slot?.resizing
        setCurrent(slot ? { url, slot } : null)
      }
    )
    const endResize = (): void => {
      if (!resizing || useCodeMode.getState().session?.id !== sessionId) {
        return
      }
      frame.current?.contentWindow?.postMessage(
        { channel: CODE_CONVERSATION_SLOT_CHANNEL, sessionId, action: 'endResize' },
        origin
      )
    }
    const recoverReleasedMouse = (event: MouseEvent): void => {
      if (event.buttons === 0) {
        endResize()
      }
    }
    window.addEventListener('mouseup', endResize, true)
    window.addEventListener('blur', endResize)
    window.addEventListener('mousemove', recoverReleasedMouse)
    return () => {
      endResize()
      stopObserving()
      window.removeEventListener('mouseup', endResize, true)
      window.removeEventListener('blur', endResize)
      window.removeEventListener('mousemove', recoverReleasedMouse)
    }
  }, [frame, sessionId, url])
  return current?.url === url ? current.slot : null
}
