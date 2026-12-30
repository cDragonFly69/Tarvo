import type { Translate } from '@/i18n/use-translate'
import { isImageOperation } from '../../../../../../shared/native-chat/transcript/images/native-chat-generated-image'
import {
  nativeChatSlotOffersFork,
  type NativeChatSideChatForkOffer
} from '../../messages/actions/native-chat-side-chat-fork-point'
import {
  nativeChatAgentRowHasImages,
  nativeChatAgentRowWords
} from '../../messages/rows/native-chat-message-row-words'
import type { NativeChatMessageSlot, NativeChatTranscriptSlot } from './native-chat-transcript-slot'

/** Marks the row of each turn that holds its response's actions, and the conversation's newest
 *  response. Returns the newest row that offers a fork, when asked. */
export function markNativeChatResponseHolders(
  drawn: readonly NativeChatTranscriptSlot[],
  {
    introTurn,
    forkOffer,
    t
  }: {
    introTurn: string | null | undefined
    forkOffer?: NativeChatSideChatForkOffer
    t?: Translate
  }
): NativeChatMessageSlot | undefined {
  // One action holder per turn: its last drawn response with words, else (when folding hid them)
  // its last drawn image response. Tools and thoughts never hold them.
  const lastWordsByTurn = new Map<string, NativeChatMessageSlot>()
  const lastImageByTurn = new Map<string, NativeChatMessageSlot>()
  let newestOffered: NativeChatMessageSlot | undefined
  for (const slot of drawn) {
    if (slot.kind !== 'message') {
      continue
    }
    if (forkOffer && nativeChatSlotOffersFork(slot, forkOffer)) {
      newestOffered = slot
    }
    if (slot.turnKey === undefined) {
      continue
    }
    slot.endsResponse = false
    if (!slot.drawsMessage || slot.message.role !== 'assistant' || slot.turnKey === introTurn) {
      continue
    }
    if (
      !slot.message.blocks.some(isImageOperation) &&
      nativeChatAgentRowWords(slot.message, t).length > 0
    ) {
      lastWordsByTurn.set(slot.turnKey, slot)
    } else if (nativeChatAgentRowHasImages(slot.message, t)) {
      lastImageByTurn.set(slot.turnKey, slot)
    }
  }
  for (const slot of lastWordsByTurn.values()) {
    slot.endsResponse = true
  }
  for (const [turnKey, slot] of lastImageByTurn) {
    if (!lastWordsByTurn.has(turnKey)) {
      slot.endsResponse = true
    }
  }
  const latestResponse = drawn.findLast(
    (slot) =>
      slot.kind === 'message' &&
      slot.drawsMessage &&
      !slot.receipt &&
      slot.message.role === 'assistant' &&
      (slot.endsResponse === true ||
        (slot.endsResponse === undefined && nativeChatAgentRowWords(slot.message, t).length > 0))
  )
  if (latestResponse?.kind === 'message') {
    latestResponse.latestResponse = true
  }
  return newestOffered
}
