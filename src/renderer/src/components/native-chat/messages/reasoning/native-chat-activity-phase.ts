import {
  isToolCallBlock,
  type NativeChatBlock,
  type NativeChatToolCallBlock
} from '../../../../../../shared/native-chat/native-chat-types'
import { selectActiveToolCall } from '../../../../../../shared/native-chat/tools/native-chat-tool-activity'
import { nativeChatToolCategory } from '../../../../../../shared/native-chat/tools/native-chat-tool-icon'
import type { NativeChatActiveTurnLabel } from '../../../../../../shared/native-chat/transcript/turns/native-chat-turn-status'
import type { ThinkingOrbState, ThinkingOrbVariant } from './thinking-orbs-engine'

export type NativeChatActivityPhase = ThinkingOrbState

export type NativeChatActivityActionHint = 'edit'

export type NativeChatActivityOrbLook = {
  phase: NativeChatActivityPhase
  variant?: ThinkingOrbVariant
  actionHint?: NativeChatActivityActionHint
}

const WAITING_FOR_PREFIX = 'Waiting for '
const RETRYING_PREFIX = 'Retrying'
const RECONNECTING_PREFIX = 'Reconnecting'
const COMPACTING_PREFIX = 'Compacting'

const ACTIVITY_TEXT_LOOK: Readonly<Record<string, NativeChatActivityOrbLook>> = {
  'Thinking through the request': { phase: 'reasoning', variant: 'default' },
  'Updating the plan': { phase: 'reasoning', variant: 'twins' },
  'Reviewing tool results': { phase: 'reasoning', variant: 'twins' },
  'Reviewing changes': { phase: 'reasoning', variant: 'twins' },
  'Searching the web': { phase: 'searching', variant: 'lighthouse' },
  'Compacting the conversation': { phase: 'compacting', variant: 'default' },
  'Coordinating with another agent': { phase: 'background', variant: 'spiral' },
  Waiting: { phase: 'waiting', variant: 'default' },
  'Retrying…': { phase: 'retrying', variant: 'default' },
  Retrying: { phase: 'retrying', variant: 'default' },
  'Running a command': { phase: 'working', variant: 'default' },
  'Editing files': { phase: 'working', variant: 'default', actionHint: 'edit' },
  'Using an external tool': { phase: 'working', variant: 'gyro' },
  'Drafting a response': { phase: 'working', variant: 'gyro' },
  'Inspecting an image': { phase: 'searching', variant: 'default' },
  'Generating an image': { phase: 'working', variant: 'gyro' },
  'Processing workspace guidance': { phase: 'working', variant: 'gyro' },
  Connecting: { phase: 'idle', variant: 'default' },
  Starting: { phase: 'idle', variant: 'default' },
  Idle: { phase: 'idle', variant: 'blink' }
}

function browserToolVariant(call: NativeChatToolCallBlock): ThinkingOrbVariant<'using'> {
  const input = call.input && typeof call.input === 'object' ? call.input : null
  const raw =
    input && 'command' in input && typeof input.command === 'string'
      ? input.command
      : input && 'action' in input && typeof input.action === 'string'
        ? input.action
        : call.name.replaceAll('_', ' ')
  const text = raw.toLowerCase()
  if (/\b(screenshot|snap|capture)\b/.test(text)) {
    return 'snap'
  }
  if (/\bscroll\b/.test(text)) {
    return 'scroll'
  }
  if (/\b(type|fill|input|press|keyboard)\b/.test(text)) {
    return 'type'
  }
  if (/\bzoom\b/.test(text)) {
    return 'zoom'
  }
  if (/\brecord\b/.test(text)) {
    return 'record'
  }
  if (/\btap\b/.test(text)) {
    return 'tap'
  }
  return 'default'
}

export function resolveNativeChatLiveLineLook(
  resolved: NativeChatActiveTurnLabel,
  { thinking = false }: { thinking?: boolean } = {}
): NativeChatActivityOrbLook | null {
  if (resolved.source === 'status') {
    if (resolved.key === 'stopping') {
      return null
    }
    return resolved.key === 'thinking'
      ? { phase: 'reasoning', variant: 'default' }
      : { phase: 'working', variant: 'default' }
  }
  if (Object.hasOwn(ACTIVITY_TEXT_LOOK, resolved.text)) {
    return ACTIVITY_TEXT_LOOK[resolved.text]
  }
  if (resolved.text.startsWith(WAITING_FOR_PREFIX)) {
    return { phase: 'waiting', variant: 'default' }
  }
  if (resolved.text.startsWith(RETRYING_PREFIX) || resolved.text.startsWith(RECONNECTING_PREFIX)) {
    return { phase: 'retrying', variant: 'default' }
  }
  if (resolved.text.startsWith(COMPACTING_PREFIX)) {
    return { phase: 'compacting', variant: 'default' }
  }
  // Streaming reasoning headlines arrive as free-form activity text while thinking is active.
  return thinking
    ? { phase: 'reasoning', variant: 'default' }
    : { phase: 'working', variant: 'default' }
}

export function resolveNativeChatLiveLinePhase(
  resolved: NativeChatActiveTurnLabel,
  options: { thinking?: boolean } = {}
): NativeChatActivityPhase | null {
  return resolveNativeChatLiveLineLook(resolved, options)?.phase ?? null
}

export function resolveNativeChatToolRunLook(
  blocks: readonly NativeChatBlock[],
  { activeTurnIsWorking }: { activeTurnIsWorking?: boolean } = {}
): NativeChatActivityOrbLook {
  const activeCall =
    selectActiveToolCall(blocks, { activeTurnIsWorking }) ?? blocks.findLast(isToolCallBlock)
  if (!activeCall) {
    return { phase: 'reasoning', variant: 'default' }
  }
  switch (nativeChatToolCategory(activeCall.name, activeCall.mcpIdentity, activeCall.input)) {
    case 'webSearch':
      return { phase: 'searching', variant: 'lighthouse' }
    case 'search':
    case 'read':
    case 'listFiles':
      return { phase: 'searching', variant: 'default' }
    case 'browser':
      return { phase: 'using', variant: browserToolVariant(activeCall) }
    case 'subAgentActivity':
      return { phase: 'background', variant: 'spiral' }
    case 'todoList':
      return { phase: 'reasoning', variant: 'twins' }
    case 'mcpToolCall':
      return { phase: 'working', variant: 'gyro' }
    case 'fileChange':
      return { phase: 'working', variant: 'default', actionHint: 'edit' }
    case 'unknown':
    case 'other':
    case null:
      return { phase: 'working', variant: 'default' }
  }
}

export function resolveNativeChatToolRunPhase(
  blocks: readonly NativeChatBlock[],
  options: { activeTurnIsWorking?: boolean } = {}
): NativeChatActivityPhase {
  return resolveNativeChatToolRunLook(blocks, options).phase
}
