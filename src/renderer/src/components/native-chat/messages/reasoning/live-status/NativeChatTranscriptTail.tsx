import type { NativeChatLiveLine } from '../../../../../../../shared/native-chat/transcript/row-content/native-chat-live-line'
import type { NativeChatAwaitingInput } from '../../../../../../../shared/native-chat/transcript/turns/native-chat-terminal-turn'
import type { transcriptTailRow } from '../../../conversation/slots/native-chat-transcript-tail-row'
import { NativeChatAwaitingInputRow } from '../../../prompts/NativeChatAwaitingInputRow'
import type { NativeChatTranscriptRowContext } from '../../rows/NativeChatTranscriptRow'
import { NativeChatTurnActivityLine } from '../NativeChatTurnActivityLine'
import { NativeChatAwaitingYouRow } from './NativeChatAwaitingYouRow'

/** The one line under the transcript: what the agent is doing, or what it waits on the reader for. */
export function NativeChatTranscriptTail({
  line,
  row,
  awaitingInput,
  context
}: {
  line: NativeChatLiveLine | null
  row: ReturnType<typeof transcriptTailRow>
  awaitingInput: NativeChatAwaitingInput | null
  context: NativeChatTranscriptRowContext
}): React.JSX.Element | null {
  if (line) {
    return <NativeChatTurnActivityLine line={line} context={context} />
  }
  switch (row) {
    case 'awaiting-input':
      return <NativeChatAwaitingInputRow subject={null} pending />
    case 'awaiting-card':
      return <NativeChatAwaitingYouRow awaiting={awaitingInput} />
    case 'activity':
    case null:
      return null
  }
}
