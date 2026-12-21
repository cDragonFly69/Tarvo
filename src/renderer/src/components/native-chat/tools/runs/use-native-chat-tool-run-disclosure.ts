import { useEffect, useRef } from 'react'
import { useNativeChatDisclosure } from '../../messages/disclosure/native-chat-disclosure-store'
import type { NativeChatDiffReveal } from '../../../../../../shared/native-chat/tools/native-chat-turn-diffs'

/** Keep active and settled states under separate keys so a live run starts open and settles closed. */
export function nativeChatToolRunDisclosureKey({
  disclosureId,
  live,
  expandSignal,
  revealedDiff
}: {
  disclosureId?: string
  live: boolean
  expandSignal: boolean
  revealedDiff?: NativeChatDiffReveal
}): string | undefined {
  return disclosureId === undefined
    ? undefined
    : `run:${disclosureId}:${live ? 'active' : 'settled'}:${expandSignal}:${revealedDiff?.requestId ?? '-'}`
}

/** A live run opens while working, settles collapsed, and afterwards follows the reader's toggle.
 *  `defaultOpen` keeps classic runs expanded until the reader toggles them. */
export function useNativeChatToolRunDisclosure({
  disclosureId,
  live,
  expandSignal,
  revealedDiff,
  defaultOpen = false
}: {
  disclosureId?: string
  live: boolean
  expandSignal: boolean
  revealedDiff?: NativeChatDiffReveal
  defaultOpen?: boolean
}): { open: boolean; setOpen: (next: boolean) => void } {
  const key = nativeChatToolRunDisclosureKey({ disclosureId, live, expandSignal, revealedDiff })
  const disclosure = useNativeChatDisclosure(
    key,
    Boolean(revealedDiff || expandSignal || live || defaultOpen)
  )
  const wasLive = useRef(live)
  const { setOpen } = disclosure
  const explicitlyOpened = Boolean(revealedDiff || expandSignal)
  useEffect(() => {
    const settled = wasLive.current && !live
    wasLive.current = live
    // A diff reveal or an explicit expand keeps the run open as it settles.
    if (settled && !explicitlyOpened && !defaultOpen) {
      setOpen(false)
    }
  }, [defaultOpen, explicitlyOpened, live, setOpen])
  return disclosure
}
