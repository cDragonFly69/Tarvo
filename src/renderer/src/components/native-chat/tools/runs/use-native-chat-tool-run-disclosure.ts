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

/** A live run opens while working, settles collapsed, and afterwards follows the reader's toggle. */
export function useNativeChatToolRunDisclosure({
  disclosureId,
  live,
  expandSignal,
  revealedDiff
}: {
  disclosureId?: string
  live: boolean
  expandSignal: boolean
  revealedDiff?: NativeChatDiffReveal
}): { open: boolean; setOpen: (next: boolean) => void } {
  const key = nativeChatToolRunDisclosureKey({ disclosureId, live, expandSignal, revealedDiff })
  const disclosure = useNativeChatDisclosure(key, Boolean(revealedDiff || expandSignal || live))
  const wasLive = useRef(live)
  const { setOpen } = disclosure
  useEffect(() => {
    if (wasLive.current && !live) {
      setOpen(false)
    }
    wasLive.current = live
  }, [live, setOpen])
  return disclosure
}
