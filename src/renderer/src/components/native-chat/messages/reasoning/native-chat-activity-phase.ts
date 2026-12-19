import {
  isToolCallBlock,
  type NativeChatBlock
} from '../../../../../../shared/native-chat/native-chat-types'
import { selectActiveToolCall } from '../../../../../../shared/native-chat/tools/native-chat-tool-activity'
import { nativeChatToolCategory } from '../../../../../../shared/native-chat/tools/native-chat-tool-icon'
import type { NativeChatActiveTurnLabel } from '../../../../../../shared/native-chat/transcript/turns/native-chat-turn-status'

export type NativeChatActivityPhase =
  | 'reasoning'
  | 'searching'
  | 'working'
  | 'using'
  | 'background'
  | 'compacting'
  | 'waiting'

const WAITING_FOR_PREFIX = 'Waiting for '

const ACTIVITY_TEXT_PHASE: Readonly<Record<string, NativeChatActivityPhase>> = {
  'Thinking through the request': 'reasoning',
  'Updating the plan': 'reasoning',
  'Reviewing tool results': 'reasoning',
  'Reviewing changes': 'reasoning',
  'Searching the web': 'searching',
  'Compacting the conversation': 'compacting',
  'Coordinating with another agent': 'background',
  Waiting: 'waiting',
  'Running a command': 'working',
  'Editing files': 'working',
  'Using an external tool': 'working',
  'Drafting a response': 'working',
  'Inspecting an image': 'working',
  'Generating an image': 'working',
  'Processing workspace guidance': 'working'
}

export function resolveNativeChatLiveLinePhase(
  resolved: NativeChatActiveTurnLabel,
  { thinking = false }: { thinking?: boolean } = {}
): NativeChatActivityPhase | null {
  if (resolved.source === 'status') {
    if (resolved.key === 'stopping') {
      return null
    }
    return resolved.key === 'thinking' ? 'reasoning' : 'working'
  }
  const exact = ACTIVITY_TEXT_PHASE[resolved.text]
  if (exact) {
    return exact
  }
  if (resolved.text.startsWith(WAITING_FOR_PREFIX)) {
    return 'waiting'
  }
  // Streaming reasoning headlines arrive as free-form activity text while thinking is active.
  return thinking ? 'reasoning' : 'working'
}

export function resolveNativeChatToolRunPhase(
  blocks: readonly NativeChatBlock[],
  { activeTurnIsWorking }: { activeTurnIsWorking?: boolean } = {}
): NativeChatActivityPhase {
  const activeCall =
    selectActiveToolCall(blocks, { activeTurnIsWorking }) ?? blocks.findLast(isToolCallBlock)
  if (!activeCall) {
    return 'reasoning'
  }
  switch (nativeChatToolCategory(activeCall.name, activeCall.mcpIdentity, activeCall.input)) {
    case 'search':
    case 'listFiles':
    case 'webSearch':
      return 'searching'
    case 'browser':
      return 'using'
    case 'subAgentActivity':
      return 'background'
    case 'todoList':
      return 'reasoning'
    case 'read':
    case 'fileChange':
    case 'mcpToolCall':
    case 'unknown':
    case 'other':
    case null:
      return 'working'
  }
}
