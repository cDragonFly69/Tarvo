// Count only rendered rows: virtualized entries reserve height even when React would render null.

import type { NativeChatMessage } from '../../../../../../shared/native-chat/native-chat-types'
import { nativeChatAutomationTurnKeys } from '../../../../../../shared/native-chat/transcript/turns/native-chat-automation-turns'
import { nativeChatActingTurnKeys } from '../../../../../../shared/native-chat/transcript/turns/native-chat-acting-turns'
import { isNativeChatTavroCard } from '../../../../../../shared/native-chat/native-chat-tavro-card'
import { isNativeChatAutoContinueMessage } from '../../../../../../shared/native-chat/transcript/continuation/native-chat-auto-continue-message'
import { isNativeChatCompactCommandMessage } from '../../../../../../shared/native-chat/transcript/turns/native-chat-compact-turn'
import { isNativeChatRowInLiveWorkingTurn } from '../../../../../../shared/native-chat/transcript/turns/native-chat-live-turn-membership'
import { nativeChatTurnBarRows } from '../../../../../../shared/native-chat/transcript/turns/native-chat-turn-grouping'
import {
  NATIVE_CHAT_EMPTY_TURN_FOLD,
  nativeChatTurnFold,
  nativeChatTurnFoldRow
} from '../../../../../../shared/native-chat/transcript/folding/native-chat-turn-fold'
import { nativeChatRowRendersContent } from '../../../../../../shared/native-chat/transcript/row-content/native-chat-row-content'
import { nativeChatActiveReasoningId } from '../../../../../../shared/native-chat/transcript/row-content/native-chat-reasoning-row'
import { nativeChatMarkdownImageSources } from '../../markdown/native-chat-markdown-image-sources'
import { NATIVE_CHAT_SUBAGENT_HEAD_PX } from '../../viewport/virtualization/native-chat-row-height-estimate'
import { nativeChatMessageSlotHeight } from './native-chat-message-slot-height'
import { nativeChatTurnTaskLists } from '../../../../../../shared/native-chat/input/task-lists/native-chat-task-list-state'
import type { NativeChatSubagentHead } from '../../subagents/native-chat-subagent-scope'
import { compareNativeChatDisplayMessages as compareMessages } from '../../../../../../shared/native-chat/transcript/messages/native-chat-message-order'
import { isImageOperation } from '../../../../../../shared/native-chat/transcript/images/native-chat-generated-image'
import {
  nativeChatRowRendersProse,
  nativeChatRowSpeaksOrActs
} from '../../../../../../shared/native-chat/transcript/folding/native-chat-trailing-run'
import { nativeChatTranscriptWorkRuns } from '../../tools/runs/native-chat-transcript-work-runs'
import { nativeChatBotItemNoteClusters } from '../../bot-items/native-chat-bot-item-note-clusters'
import { markNativeChatActivityJoins } from './native-chat-activity-row-joins'
import {
  nativeChatAgentRowHasImages,
  nativeChatAgentRowWords
} from '../../messages/rows/native-chat-message-row-words'

import type { NativeChatTranscriptSlotsInput } from './native-chat-transcript-input'
import {
  nativeChatSideChatForkPoint,
  nativeChatSlotOffersFork,
  type NativeChatSideChatForkPoint
} from '../../messages/actions/native-chat-side-chat-fork-point'
import { markNativeChatResponseActionsHang } from './native-chat-response-actions-hang'
import {
  nativeChatBotIntroTurn,
  nativeChatShownRows,
  nativeChatSilentCompactTurns
} from './native-chat-quiet-turn-rows'
import type { Translate } from '../../../../i18n/use-translate'

import type { NativeChatMessageSlot, NativeChatTranscriptSlot } from './native-chat-transcript-slot'
export type {
  NativeChatMessageSlot,
  NativeChatTranscriptSlot,
  NativeChatSubagentHeadSlot
} from './native-chat-transcript-slot'

const NO_SUBAGENT_HEADS: readonly NativeChatSubagentHead[] = []

export function buildNativeChatTranscriptSlots(
  input: NativeChatTranscriptSlotsInput,
  t?: Translate
): NativeChatTranscriptSlot[] {
  return buildNativeChatTranscript(input, t).slots
}

/** The transcript's slots and, when asked (`forkOffer`), where a side chat forks. */
export function buildNativeChatTranscript(
  input: NativeChatTranscriptSlotsInput,
  t?: Translate
): {
  slots: NativeChatTranscriptSlot[]
  forkPoint: NativeChatSideChatForkPoint | null
  /** Settled quiet turns, drawn or still fading out. */
  quietTurnKeys: ReadonlySet<string>
  silentCompactTurns: ReadonlySet<string>
} {
  const {
    imageSources = nativeChatMarkdownImageSources,
    unresolvedRowIds,
    typography,
    turnKeys,
    liveTurnKey,
    receipts,
    turnStatuses,
    turnDiffs,
    openedPullRequests: openedPullRequestsByTurn,
    expandedTurnKeys,
    isWorking,
    lifecycleWorking,
    subagentHeads = NO_SUBAGENT_HEADS,
    liveReasoningId = null,
    forkOffer
  } = input
  const settledTurnKeys = new Set(
    Object.entries(turnStatuses.completedByTurn)
      .filter(([, status]) => status.workedSeconds != null)
      .map(([turnKey]) => turnKey)
  )
  const { quiet, leaving, messages } = nativeChatShownRows(input, settledTurnKeys, imageSources)
  // Liveness follows the turn frontier, not a call’s stale running flag.
  const trailingRunIndex = messages.findLastIndex((message) =>
    nativeChatRowSpeaksOrActs(message, nativeChatRowRendersProse(message), receipts)
  )
  // Only the live working turn's tail thought may animate; anything after it settles it.
  const activeReasoningId = nativeChatActiveReasoningId(
    messages,
    (index) =>
      !quiet.rows.has(index) &&
      isNativeChatRowInLiveWorkingTurn(
        turnKeys[index],
        liveTurnKey,
        isWorking || lifecycleWorking,
        unresolvedRowIds?.has(messages[index]!.id)
      ),
    (index) => quiet.rows.has(index)
  )
  // Without settled turns no row can fold; avoid deriving the entire history just to discard it.
  const { foldedRows, foldableTurnKeys } =
    input.foldSettledTurns === false || settledTurnKeys.size === 0
      ? NATIVE_CHAT_EMPTY_TURN_FOLD
      : nativeChatTurnFold({
          rows: messages.map((message, index) =>
            nativeChatTurnFoldRow(message, turnKeys[index], receipts.get(message.id))
          ),
          settledTurnKeys,
          expandedTurnKeys
        })
  const bars = nativeChatTurnBarRows(messages, turnKeys)
  const automationTurns = nativeChatAutomationTurnKeys(messages, turnKeys)
  const actingTurns = nativeChatActingTurnKeys(messages, turnKeys)
  const introTurn = nativeChatBotIntroTurn(input, messages)
  const turnTasks = nativeChatTurnTaskLists(messages, turnKeys)
  const silentCompact = nativeChatSilentCompactTurns(input, messages, turnTasks, foldableTurnKeys)
  // File and plan summaries share the turn's opening anchor, including promptless turns.
  const lastRowByTurn = new Map<string, number>()
  turnKeys.forEach((turnKey, index) => {
    if (turnKey !== undefined) {
      lastRowByTurn.set(turnKey, index)
    }
  })
  const slots: NativeChatTranscriptSlot[] = []
  let nextHead = 0
  /** Heads whose first row comes before `message`; undefined flushes the rest. */
  const pushHeadsBefore = (message: NativeChatMessage | undefined): void => {
    for (; nextHead < subagentHeads.length; nextHead += 1) {
      const head = subagentHeads[nextHead]!
      if (message !== undefined && compareMessages(head.first.message, message) >= 0) {
        return
      }
      slots.push({
        kind: 'subagent',
        agentId: head.agentId,
        turnKey: head.first.turnKey,
        entry: head.entry,
        estimatedHeight: NATIVE_CHAT_SUBAGENT_HEAD_PX * (typography?.spacingScale ?? 1)
      })
    }
  }
  for (const [index, message] of messages.entries()) {
    if (quiet.rows.has(index)) {
      continue
    }
    pushHeadsBefore(message)
    const turnKey = turnKeys[index]
    const receipt = receipts.get(message.id)
    const bar = turnKey === undefined || turnKey === introTurn ? undefined : bars.get(turnKey)
    // A turn's bar draws at its first row, so a message folded into it (a steer) carries none.
    const status =
      turnKey === undefined ||
      bar?.index !== index ||
      quiet.turns.has(turnKey) ||
      silentCompact.has(turnKey)
        ? undefined
        : turnKey === liveTurnKey
          ? (turnStatuses.active ?? undefined)
          : (turnStatuses.completedByTurn[turnKey] ?? undefined)
    const endsTurn = turnKey !== undefined && lastRowByTurn.get(turnKey) === index
    const opensTurn = turnKey !== undefined && bar?.index === index
    const turnDiff = opensTurn ? turnDiffs.get(turnKey) : undefined
    const plan = opensTurn ? turnTasks.get(turnKey) : undefined
    const tasks = plan?.tasks.length ? plan : undefined
    const openedPullRequests = endsTurn ? openedPullRequestsByTurn?.get(turnKey) : undefined
    const folded = foldedRows.has(index)
    // Exclude nondrawing folded rows so virtualized estimates cannot leave empty gaps.
    const activeTurnIsWorking = isNativeChatRowInLiveWorkingTurn(
      turnKey,
      liveTurnKey,
      isWorking || lifecycleWorking,
      unresolvedRowIds?.has(message.id)
    )
    const compactCommand = isNativeChatCompactCommandMessage(message)
    const drawsRow =
      receipt !== undefined ||
      (!folded &&
        message.mergedInto === undefined &&
        !isNativeChatAutoContinueMessage(message) &&
        !compactCommand &&
        (isNativeChatTavroCard(message) || nativeChatRowRendersContent(message.blocks)) &&
        message.id !== liveReasoningId)
    if (drawsRow || status || turnDiff || tasks || openedPullRequests) {
      slots.push({
        kind: 'message',
        message,
        turnKey,
        activeTurnIsWorking,
        trailingRun: index === trailingRunIndex,
        ...(message.id === activeReasoningId ? { liveReasoningId: message.id } : {}),
        receipt,
        status: status ?? undefined,
        statusAbove: bar?.above === true && Boolean(status || turnDiff || tasks),
        ...(leaving.rows.has(index)
          ? { leaving: 'row' as const }
          : status !== undefined && leaving.turns.has(turnKey!) && { leaving: 'bar' as const }),
        folded,
        drawsMessage: drawsRow,
        turnFolds: turnKey !== undefined && foldableTurnKeys.has(turnKey),
        ...(turnKey !== undefined && automationTurns.has(turnKey) && { inAutomationTurn: true }),
        ...(turnKey !== undefined && actingTurns.has(turnKey) && { inActingTurn: true }),
        turnDiff,
        ...(tasks ? { turnTasks: tasks } : {}),
        ...(turnKey !== undefined && turnTasks.has(turnKey) ? { hasTurnTaskSummary: true } : {}),
        openedPullRequests,
        estimatedHeight: nativeChatMessageSlotHeight(
          message,
          {
            receipt,
            status: status ?? undefined,
            turnDiff,
            turnTasks: tasks,
            openedPullRequests,
            folded: folded || compactCommand
          },
          typography
        )
      })
    }
  }
  pushHeadsBefore(undefined)
  const drawn = nativeChatBotItemNoteClusters(
    nativeChatTranscriptWorkRuns(slots, typography, input.groupThoughts),
    typography
  )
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
  for (let index = 0; index < drawn.length - 1; index += 1) {
    const slot = drawn[index]!
    const next = drawn[index + 1]!
    if (
      slot.kind === 'message' &&
      next.kind === 'message' &&
      slot.turnKey !== undefined &&
      next.turnKey === slot.turnKey &&
      // The agent's own next step, not a notice or task row that trails its answer.
      (next.message.role === 'assistant' || next.message.role === 'reasoning') &&
      next.drawsMessage &&
      next.leaving !== 'row'
    ) {
      slot.continuesTurn = true
    }
  }
  markNativeChatResponseActionsHang(drawn, typography)
  markNativeChatActivityJoins(drawn, typography)
  return {
    slots: drawn,
    silentCompactTurns: silentCompact,
    quietTurnKeys: leaving.turns.size ? new Set([...quiet.turns, ...leaving.turns]) : quiet.turns,
    forkPoint: forkOffer
      ? nativeChatSideChatForkPoint(newestOffered, isWorking || lifecycleWorking)
      : null
  }
}
