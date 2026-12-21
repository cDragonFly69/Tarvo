import { useIsAntigravityNativeChat } from '../../native-chat-agent-context'
import { NativeChatReasoningBody } from '../../messages/reasoning/NativeChatReasoningDisclosure'
import { NativeChatReasoningRow } from '../../messages/reasoning/NativeChatReasoningRow'
import { createContext, isValidElement, useContext, useMemo } from 'react'
import type { NativeChatToolRunRow } from './native-chat-tool-run-rows'
import type {
  NativeChatBlock,
  NativeChatMessage
} from '../../../../../../shared/native-chat/native-chat-types'
import { deriveNativeChatRowContent } from '../../../../../../shared/native-chat/transcript/row-content/native-chat-row-content'
import {
  nativeChatWorkRunEditKey,
  nativeChatWorkRunEntries
} from '../../../../../../shared/native-chat/transcript/folding/native-chat-work-run'
import { stageBesideStreamedText } from '../../../../../../shared/agent-session/view/structured-agent-session-streamed-text-rows'
import { positionsRevisedFrom } from '../../../../../../shared/agent-session/view/revised-in-place-lists'
import type { NativeChatToolRunAsides } from './NativeChatToolRun'
import type { NativeChatDiffReveal } from '../../../../../../shared/native-chat/tools/native-chat-turn-diffs'

export type NativeChatWorkRun = {
  /** Every member's tool blocks, in order: the run's one block list. */
  blocks: NativeChatBlock[]
  /** The thoughts, among the calls they came between. */
  asides: NativeChatToolRunAsides
  /** The diff reveal aimed at a member, in the run's own edit numbering. */
  revealedDiff: NativeChatDiffReveal | undefined
  /** First member's start stamp, for this segment's own history duration. */
  startedAt: number | null
  /** Last member's completion stamp, when the segment has ended. */
  completedAt?: number
}

/** A run's members whose text streamed since its calls were laid out, by id. */
export const NativeChatWorkRunStreamedContext = createContext<ReadonlyMap<
  string,
  NativeChatMessage
> | null>(null)

/** A thought among a run's calls, drawn with its newest streamed text. */
function NativeChatWorkRunThought({
  message,
  liveReasoningId
}: {
  message: NativeChatMessage
  liveReasoningId: string | undefined
}): React.JSX.Element | null {
  const current = useContext(NativeChatWorkRunStreamedContext)?.get(message.id) ?? message
  const markdown = deriveNativeChatRowContent(current.blocks).markdown
  if (!useIsAntigravityNativeChat()) {
    return markdown.trim() ? <NativeChatReasoningBody markdown={markdown} /> : null
  }
  return (
    <NativeChatReasoningRow
      message={current}
      markdown={markdown}
      turnIsWorking={liveReasoningId === current.id}
    />
  )
}

function SettledThoughts({
  messages
}: {
  messages: readonly NativeChatMessage[]
}): React.JSX.Element | null {
  const streamed = useContext(NativeChatWorkRunStreamedContext)
  const segments = useMemo(
    () =>
      messages.flatMap((original) => {
        const message = streamed?.get(original.id) ?? original
        const markdown = deriveNativeChatRowContent(message.blocks).markdown
        return markdown.trim() ? [{ message, markdown }] : []
      }),
    [messages, streamed]
  )
  const first = segments[0]
  return first ? <NativeChatReasoningRow {...first} history={segments} /> : null
}

/** Only visible rows separate thoughts once passed calls have been folded away. */
export function mergeSettledThoughts(rows: NativeChatToolRunRow[]): NativeChatToolRunRow[] {
  const result: NativeChatToolRunRow[] = []
  let pending: NativeChatMessage[] = []
  const flush = (): void => {
    const first = pending[0]
    if (!first) {
      return
    }
    const key = `thought:${first.id}`
    result.push({
      kind: 'aside',
      key,
      focusable: true,
      element: <SettledThoughts key={key} messages={pending} />
    })
    pending = []
  }
  for (const row of rows) {
    if (
      row.kind === 'aside' &&
      row.element.type === NativeChatWorkRunThought &&
      isValidElement<React.ComponentProps<typeof NativeChatWorkRunThought>>(row.element)
    ) {
      const { message, liveReasoningId } = row.element.props
      if (message.id !== liveReasoningId) {
        pending.push(message)
        continue
      }
    }
    flush()
    result.push(row)
  }
  flush()
  return result
}

/** Members that differ from the run as laid out; null when none do. */
export function useNativeChatWorkRunStreamed(
  members: readonly NativeChatMessage[] | undefined
): ReadonlyMap<string, NativeChatMessage> | null {
  return useMemo(() => {
    if (!members) {
      return null
    }
    const laidOut = stageBesideStreamedText(members)
    if (laidOut === members) {
      return null
    }
    const streamed = new Map<string, NativeChatMessage>()
    // A revision patched in place names its changed members, so a long run isn't walked each frame.
    const at = positionsRevisedFrom(members, laidOut)
    if (at) {
      for (const index of at) {
        const member = members[index]
        if (member && member !== laidOut[index]) {
          streamed.set(member.id, member)
        }
      }
      return streamed
    }
    members.forEach((member, index) => {
      if (member !== laidOut[index]) {
        streamed.set(member.id, member)
      }
    })
    return streamed
  }, [members])
}

export function useNativeChatWorkRun(
  streamedMembers: readonly NativeChatMessage[] | undefined,
  {
    revealedDiff,
    liveReasoningId
  }: {
    revealedDiff: NativeChatDiffReveal | undefined
    liveReasoningId?: string | undefined
  }
): NativeChatWorkRun | undefined {
  // Laid out from the run before its thoughts streamed: their text reaches them by context, so a
  // streaming thought leaves the calls, header and asides as they were.
  const members = streamedMembers && stageBesideStreamedText(streamedMembers)
  const entries = useMemo(() => {
    if (!members) {
      return undefined
    }
    const { blocks, thoughtsBefore, thoughtsAfter } = nativeChatWorkRunEntries(members)
    const thought = (message: NativeChatMessage): React.JSX.Element => (
      // Keyed by the thought, so it stays mounted as calls arrive after it.
      <NativeChatWorkRunThought
        key={`thought:${message.id}`}
        message={message}
        liveReasoningId={liveReasoningId}
      />
    )
    const before = new Map<NativeChatBlock, React.JSX.Element[]>()
    for (const [block, thoughts] of thoughtsBefore) {
      before.set(block, thoughts.map(thought))
    }
    const start = members[0]?.timestamp
    const end = members.at(-1)?.completedAt
    const thoughtDurationMs =
      blocks.length === 0 && typeof start === 'number' && end !== undefined && end > start
        ? end - start
        : undefined
    return {
      blocks,
      asides: { before, after: thoughtsAfter.map(thought), thoughtDurationMs },
      startedAt: typeof start === 'number' ? start : null,
      ...(end !== undefined ? { completedAt: end } : {})
    }
  }, [liveReasoningId, members])
  const runReveal = useMemo(() => {
    const editKey =
      entries && revealedDiff
        ? nativeChatWorkRunEditKey(members ?? [], entries.blocks, revealedDiff)
        : null
    return revealedDiff && editKey ? { ...revealedDiff, editKey } : undefined
  }, [entries, members, revealedDiff])
  return useMemo(() => entries && { ...entries, revealedDiff: runReveal }, [entries, runReveal])
}
