import {
  isToolCallBlock,
  type NativeChatBlock
} from '../../../../../../shared/native-chat/native-chat-types'
import type { NativeChatMessage } from '../../../../../../shared/native-chat/native-chat-types'
import { pairNativeChatToolResults } from '../../../../../../shared/native-chat/tools/native-chat-tool-pairing'
import type { NativeChatToolRunAsides } from './NativeChatToolRun'
import {
  nativeChatActivityAsideText,
  type NativeChatActivityPreviewEntry
} from './NativeChatActivityPreview'

/** Latest three thought/tool rows shown under a live WorkLog summary. */
export function nativeChatToolRunPreviewEntries(
  headerBlocks: readonly NativeChatBlock[],
  asides: NativeChatToolRunAsides | undefined,
  streamedMembers: ReadonlyMap<string, NativeChatMessage> | null
): NativeChatActivityPreviewEntry[] {
  const { resultByCall } = pairNativeChatToolResults(headerBlocks)
  const entries: NativeChatActivityPreviewEntry[] = []
  let thoughtIndex = 0
  const pushThought = (element: React.JSX.Element): void => {
    const text = nativeChatActivityAsideText(element, streamedMembers)
    if (text !== null) {
      entries.push({ kind: 'thought', key: `thought:${thoughtIndex}`, text })
    }
    thoughtIndex += 1
  }
  for (const [blockIndex, block] of headerBlocks.entries()) {
    for (const aside of asides?.before.get(block) ?? []) {
      pushThought(aside)
    }
    if (isToolCallBlock(block)) {
      const result = resultByCall.get(block)
      entries.push({
        kind: 'tool',
        key: `tool:${blockIndex}:${block.callId ?? ''}`,
        block,
        ...(result !== undefined ? { result } : {})
      })
    }
  }
  for (const aside of asides?.after ?? []) {
    pushThought(aside)
  }
  return entries.slice(-3)
}
