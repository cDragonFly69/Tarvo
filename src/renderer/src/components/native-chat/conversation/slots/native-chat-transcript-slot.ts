import type {
  NativeChatBlock,
  NativeChatMessage,
  NativeChatSubagentEntry
} from '../../../../../../shared/native-chat/native-chat-types'
import type { NativeChatTurnStatus } from '../../../../../../shared/native-chat/transcript/turns/native-chat-turn-status'
import type { NativeChatResolvedPrompt } from '../../../../../../shared/native-chat/input/questions/native-chat-resolution-receipt'
import type { NativeChatTurnDiff } from '../../../../../../shared/native-chat/tools/native-chat-turn-diffs'
import type { NativeChatTaskList } from '../../../../../../shared/native-chat/input/task-lists/native-chat-task-list'
import type { NativeChatOpenedPullRequest } from '../../../../../../shared/native-chat/tools/native-chat-opened-pull-requests'

export type NativeChatTranscriptSlot = NativeChatMessageSlot | NativeChatSubagentHeadSlot

/** Opens a subagent no loaded roster row names, at its first row. */
export type NativeChatSubagentHeadSlot = {
  kind: 'subagent'
  agentId: string
  /** The conversation turn the head sits in, so the outline rail can place it. */
  turnKey: string | undefined
  /** The roster's entry for the agent; absent when no roster names it. */
  entry: NativeChatSubagentEntry | undefined
  estimatedHeight: number
}

export type NativeChatMessageSlot = {
  kind: 'message'
  message: NativeChatMessage
  turnKey: string | undefined
  /** The row's own turn is the one still running, so its tools stay live. */
  activeTurnIsWorking: boolean
  /** Only newer speech/actions settle the trailing run; reasoning stays in the batch. */
  trailingRun: boolean
  /** The live working turn's sole tail thought, the only reasoning row that may animate. */
  liveReasoningId?: string
  /** Resolved approval/question stands in for the message it answered. */
  receipt: NativeChatResolvedPrompt | undefined
  /** Turn timing shown under this row, already filtered to "should render". */
  status: NativeChatTurnStatus | undefined
  /** Provider-opened turns have no prompt; draw their bar at the turn position. */
  statusAbove?: boolean
  /** In a quiet turn that just settled, what fades out and then goes: the row, or only its bar. */
  leaving?: 'row' | 'bar'
  /** Fold prose/tools behind turn status while retaining work that outlives the turn. */
  folded: boolean
  /** False when only turn chrome draws: empty/folded rows or reasoning owned by the live line. */
  drawsMessage: boolean
  /** Whether this row's turn hides anything, so its status row offers a caret. */
  turnFolds: boolean
  /** The agent's next row in the same turn follows directly, so the two sit close. */
  continuesTurn?: boolean
  /** Its turn opens with an automation's row, which stands for a quiet reply. */
  inAutomationTurn?: boolean
  /** Its turn did something others see, such as changing an item or posting. */
  inActingTurn?: boolean
  /** In a turn: whether this row holds its response actions, even when tools or thoughts follow:
   *  the last drawn response with words, else the last with images. Absent outside a turn. */
  endsResponse?: boolean
  /** This response is the newest one in the conversation. */
  latestResponse?: boolean
  /** Response controls under this row may hang into the gap below it: the row draws nothing after
   *  its message, and what follows opens the next turn (the person's bubble or an agent's card).
   *  Absent when anything else follows (a notice, a task or subagent row, the turn's bar, diff
   *  rollup or PR card), where the controls keep their own height. */
  actionsHang?: boolean
  /** The turn's changed files, under its last row once it settles. */
  turnDiff: NativeChatTurnDiff | undefined
  turnTasks?: NativeChatTaskList
  hasTurnTaskSummary?: boolean
  /** Pull requests this row's turn opened, drawn after it. */
  openedPullRequests?: readonly NativeChatOpenedPullRequest[]
  estimatedHeight: number
  /** Members of an unbroken work run, with message as its head. */
  workRun?: readonly NativeChatMessage[]
  /** Its turn folds or was cut short, so its runs draw their steps without a summary of their own. */
  listsSteps?: boolean
  /** On the row that carries the turn's bar: the steps the bar sums up. */
  turnSteps?: readonly NativeChatBlock[]
  /** How a turn that did not finish ended, drawn under its last row. */
  turnEnd?: NativeChatTurnStatus
  /** Consecutive quiet item notes drawn close together, with message as the first. */
  itemNotes?: readonly NativeChatMessage[]
  /** Opens on an activity row right below the slot before's: drawn 4 px below it, not a row gap below. */
  followsActivity?: boolean
}
