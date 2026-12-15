import type { NativeChatMessage } from '../../../../../../shared/native-chat/native-chat-types'
import {
  appendNativeChatFoldUnit,
  buildNativeChatFoldUnit,
  nativeChatFoldUnitAccepts,
  type NativeChatFoldUnit
} from '../../../../../../shared/native-chat/transcript/folding/native-chat-fold-units'
import type { NativeChatToolFoldKind } from '../../../../../../shared/native-chat/tools/native-chat-tool-fold'
import { stripNoiseMessages } from '../../../../../../shared/native-chat/transcript/messages/native-chat-noise'
import type { NativeChatListScope } from './native-chat-message-list-units'

/** Extends the tail unit (or opens new units) with only the appended messages; null if orphans appear. */
export function appendNativeChatUnitMessages(args: {
  scope: NativeChatListScope
  added: readonly NativeChatMessage[]
  kinds: ReadonlyMap<NativeChatMessage, NativeChatToolFoldKind>
  place: Map<NativeChatMessage, { scope: number; unit: number }>
  scopeIndex: number
}): NativeChatFoldUnit[] | null {
  const { scope, added, kinds, place, scopeIndex } = args
  const from = Math.max(0, scope.units.length - 1)
  const head = scope.units[from]
  if (head && head.orphans.length > 0) {
    return null
  }
  const units: NativeChatFoldUnit[] = head ? [head] : []
  let current = head
  let currentIndex = from
  for (const message of added) {
    const kind = kinds.get(message)!
    if (current && nativeChatFoldUnitAccepts(current, kind, kinds)) {
      const next = appendNativeChatFoldUnit(current, [message], kinds, stripNoiseMessages)
      if (next.orphans.length > 0) {
        return null
      }
      units[currentIndex - from] = next
      current = next
    } else {
      const fresh = buildNativeChatFoldUnit(
        [message],
        scope.ids,
        kinds,
        undefined,
        stripNoiseMessages
      )
      if (fresh.orphans.length > 0) {
        return null
      }
      units.push(fresh)
      current = fresh
      currentIndex = from + units.length - 1
    }
    place.set(message, { scope: scopeIndex, unit: currentIndex })
  }
  return units
}
