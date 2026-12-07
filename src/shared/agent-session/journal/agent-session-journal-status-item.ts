import type { AgentSessionForkedFromMark } from '../conversation-naming/agent-session-fork-name'
import type { AgentSessionModelSelectionFrame } from '../options/agent-session-model-selection'
import type { AgentSessionProviderContextBoundary } from '../conversation-context/agent-session-provider-context'
import type { AgentSessionFailureRowWords } from '../failures/agent-session-failure-words'
import type {
  AgentJournalBoundedPayload,
  AgentJournalThreadGoalState,
  AgentJournalTurnLifecycle
} from './agent-session-journal-types'

type AgentJournalStatusItemFields = {
  kind: 'status'
  modelSelection?: AgentSessionModelSelectionFrame
  /** Optional display hints; unknown values retain the ordinary text fallback. */
  presentation?: string
  contextClear?: AgentSessionProviderContextBoundary
  tone?: string
  /** Legacy carrier of a turn record: written by hosts before v3, and published
   *  to clients that predate the `turn` item. New code reads turns through
   *  `readAgentJournalTurn`, never this field. */
  turnLifecycle?: AgentJournalTurnLifecycle
  /** Additive fallback for provider traffic this host cannot model yet. Older
   *  clients still render `text`; newer clients expose the bounded frame. */
  providerFrame?: {
    provider: string
    kind: string
    payload: AgentJournalBoundedPayload
  }
  /** Present on thread-goal transitions; absent on rows from older hosts. */
  threadGoal?: AgentJournalThreadGoalState
  /** On the row about a reply Tavro's own stop cut off: why Tavro stopped. Its cause is open (a newer
   *  host may name one this build does not know), so read it with `readAgentSessionTavroStop`. */
  tavroStop?: { cause: string }
  /** On the derived "Forked from" row: the chat this one was forked from. */
  forkedFrom?: AgentSessionForkedFromMark
}

/** A status row that reports no failure; its text is its writer's own. */
export type AgentJournalPlainStatusItem = AgentJournalStatusItemFields & {
  text: string
  failure?: undefined
}

export type AgentJournalStatusItem =
  | AgentJournalPlainStatusItem
  | (AgentJournalStatusItemFields &
      /** A row that reports a failure: what failed, typed, beside the sentence older clients print,
       *  both from `agentSessionFailureWords`. Absent on rows from older hosts. */
      AgentSessionFailureRowWords)
