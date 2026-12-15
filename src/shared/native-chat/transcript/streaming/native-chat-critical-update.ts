import type { AgentSessionLatestTurn } from '../../../agent-session/agent-session-wire'
import type { AgentJournalRenderItem } from '../../../agent-session/journal/agent-session-journal-types'
import { revisedInPlace } from '../../../agent-session/view/revised-in-place-lists'
import { isNativeChatAskCall } from '../../input/questions/native-chat-ask-row'
import {
  isInterruptedStatusMessage,
  type NativeChatBlock,
  type NativeChatMessage,
  type NativeChatTextBlock,
  type NativeChatTurnLifecycle
} from '../../native-chat-types'

function isPermissionName(name: string): boolean {
  const lower = name.toLowerCase()
  return lower.includes('permission') || lower.includes('approval')
}

function isCriticalTextBlock(block: NativeChatTextBlock): boolean {
  if (block.failure || block.tavroStop) {
    return true
  }
  if (block.tone === 'error' || block.tone === 'warning') {
    return true
  }
  const frameKind = block.providerFrame?.kind?.toLowerCase() ?? ''
  if (frameKind.includes('permission_denied') || frameKind.includes('guardianwarning')) {
    return true
  }
  const text = block.text.trim()
  if (text.toLowerCase().startsWith('[request interrupted')) {
    return true
  }
  return text === 'Conversation interrupted'
}

/** Typed confirmation, permission, cancellation and failure signals in one block. */
export function isCriticalNativeChatBlock(block: NativeChatBlock): boolean {
  if (block.type === 'text') {
    return isCriticalTextBlock(block)
  }
  if (block.type === 'tool-call') {
    return (
      block.state === 'failed' ||
      block.endedAs !== undefined ||
      isNativeChatAskCall(block) ||
      isPermissionName(block.name)
    )
  }
  if (block.type === 'tool-result') {
    return block.isError === true
  }
  if (block.type === 'background-task') {
    return Boolean(block.error) || block.state === 'blocked' || block.state === 'unverifiable'
  }
  if (block.type === 'subagent') {
    return block.state === 'failed'
  }
  if (block.type === 'subagent-group') {
    return block.agents.some((agent) => agent.state === 'failed')
  }
  return false
}

export function isCriticalNativeChatMessage(message: NativeChatMessage): boolean {
  if (isInterruptedStatusMessage(message)) {
    return true
  }
  if (
    message.tavroNotice === 'took-over' ||
    message.stoppedBeforeStart === true ||
    message.awaitsRetry === true
  ) {
    return true
  }
  return message.blocks.some(isCriticalNativeChatBlock)
}

function isCriticalTurnOutcome(outcome: string | undefined): boolean {
  return (
    outcome === 'failure' ||
    outcome === 'cancellation' ||
    outcome === 'interruption' ||
    outcome === 'unconfirmed'
  )
}

export function isCriticalNativeChatLatestTurnUpdate(
  previous: AgentSessionLatestTurn | null | undefined,
  next: AgentSessionLatestTurn | null | undefined
): boolean {
  if (previous === next || !next) {
    return false
  }
  const turn = next.turn
  const critical =
    turn.state === 'interrupted' ||
    turn.state === 'unverifiable' ||
    isCriticalTurnOutcome(turn.outcome)
  if (!critical) {
    return false
  }
  if (!previous) {
    return true
  }
  if (previous.itemId !== next.itemId || previous.observedAt !== next.observedAt) {
    return true
  }
  return (
    previous.turn.turnId !== turn.turnId ||
    previous.turn.state !== turn.state ||
    previous.turn.outcome !== turn.outcome ||
    previous.turn.completedAt !== turn.completedAt
  )
}

export function isCriticalNativeChatTranscriptLifecycle(
  lifecycle: NativeChatTurnLifecycle | null | undefined
): boolean {
  return lifecycle?.state === 'interrupted'
}

export function isCriticalNativeChatJournalItem(item: AgentJournalRenderItem): boolean {
  const { body } = item
  if (body.kind === 'approval' || body.kind === 'question') {
    return true
  }
  if (body.kind === 'turn') {
    return (
      body.state === 'interrupted' ||
      body.state === 'unverifiable' ||
      isCriticalTurnOutcome(body.outcome)
    )
  }
  if (body.kind === 'tool-call') {
    return body.state === 'failed' || body.endedAs !== undefined || isPermissionName(body.name)
  }
  if (body.kind === 'message') {
    return body.blocks.some(isCriticalNativeChatBlock)
  }
  if (body.kind === 'status') {
    return (
      Boolean(body.failure) ||
      Boolean(body.tavroStop) ||
      body.tone === 'error' ||
      body.tone === 'warning'
    )
  }
  return false
}

function changedIndices<T extends object>(
  previous: readonly T[],
  next: readonly T[]
): readonly number[] | null {
  const revised = revisedInPlace(next)
  if (!revised || revised.from !== previous) {
    return null
  }
  return revised.at
}

function hasCriticalChanged<T extends object>(
  previous: readonly T[] | undefined,
  next: readonly T[] | undefined,
  isCritical: (item: T) => boolean
): boolean {
  if (previous === next) {
    return false
  }
  if (!next) {
    return previous !== undefined && previous.length > 0
  }
  if (!previous) {
    return next.some(isCritical)
  }
  if (next.length < previous.length) {
    return true
  }
  const revised = changedIndices(previous, next)
  if (revised) {
    for (const index of revised) {
      const item = next[index]
      if (item && isCritical(item)) {
        return true
      }
    }
    return false
  }
  const limit = Math.min(previous.length, next.length)
  let prefix = 0
  while (prefix < limit && previous[prefix] === next[prefix]) {
    prefix += 1
  }
  if (prefix === previous.length) {
    for (let index = previous.length; index < next.length; index += 1) {
      if (isCritical(next[index]!)) {
        return true
      }
    }
    return false
  }
  if (next.length === previous.length) {
    let end = next.length - 1
    while (end >= prefix && previous[end] === next[end]) {
      end -= 1
    }
    for (let index = prefix; index <= end; index += 1) {
      if (isCritical(next[index]!)) {
        return true
      }
    }
    return false
  }
  // A revision beside an append has no single alignment; check the remaining next rows.
  for (let index = prefix; index < next.length; index += 1) {
    if (isCritical(next[index]!)) {
      return true
    }
  }
  return false
}

export function isCriticalNativeChatUpdate(
  previous: readonly NativeChatMessage[],
  next: readonly NativeChatMessage[]
): boolean {
  return hasCriticalChanged(previous, next, isCriticalNativeChatMessage)
}

export function isCriticalNativeChatJournalUpdate(
  previous: readonly AgentJournalRenderItem[] | undefined,
  next: readonly AgentJournalRenderItem[] | undefined
): boolean {
  return hasCriticalChanged(previous, next, isCriticalNativeChatJournalItem)
}
