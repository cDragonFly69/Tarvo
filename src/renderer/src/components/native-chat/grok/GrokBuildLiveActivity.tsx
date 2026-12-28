import type { NativeChatTranscriptRowContext } from '../messages/rows/NativeChatTranscriptRow'
import {
  NativeChatHeldTextSessionContext,
  NativeChatReplyRevealsContext,
  NativeChatSaveFallbackContext
} from '../markdown/native-chat-reply-reveals'
import type { NativeChatReplyReveals } from '../../../../../shared/native-chat/transcript/row-content/native-chat-reply-reveals'
import { NativeChatReasoningBody } from '../messages/reasoning/NativeChatReasoningDisclosure'
import type { NativeChatLiveLine } from '../../../../../shared/native-chat/transcript/row-content/native-chat-live-line'
import { GrokBuildProgress } from './GrokBuildProgress'
import { GrokBuildReasoningFold } from './GrokBuildReasoningFold'

/** Live Grok tail: the breathing progress row, then a separate thinking fold when a thought is open. */
export function GrokBuildLiveActivity({
  label,
  labelId,
  live,
  compacting = false,
  seconds,
  open,
  onOpenChange,
  reasoning,
  disclosureKey,
  heldReveals,
  context
}: {
  label: string
  labelId: string
  live: boolean
  compacting?: boolean
  seconds: number | null
  open: boolean
  onOpenChange: (open: boolean) => void
  reasoning: NativeChatLiveLine['reasoning']
  disclosureKey: string | undefined
  heldReveals: NativeChatReplyReveals
  context?: Pick<NativeChatTranscriptRowContext, 'heldTextSession' | 'savesAsRepliesGrow'>
}): React.JSX.Element {
  const body = reasoning ? (
    <NativeChatReplyRevealsContext.Provider value={heldReveals}>
      <NativeChatHeldTextSessionContext.Provider value={context?.heldTextSession}>
        <NativeChatSaveFallbackContext.Provider value={context?.savesAsRepliesGrow ?? false}>
          <NativeChatReasoningBody
            rowKey={disclosureKey}
            markdown={reasoning.markdown}
            streaming
            savedRevision={reasoning.message.journalRevision}
          />
        </NativeChatSaveFallbackContext.Provider>
      </NativeChatHeldTextSessionContext.Provider>
    </NativeChatReplyRevealsContext.Provider>
  ) : null
  return (
    <div data-native-chat-thinking="grok" className="flex min-w-0 flex-col gap-1">
      <div
        className="flex min-h-6 min-w-0 items-center text-chat-summary text-chat-foreground-faint"
        data-native-chat-turn-activity="true"
        data-native-chat-activity-summary="thinking"
        aria-live="polite"
        aria-atomic="true"
      >
        <span id={labelId} className="min-w-0">
          <GrokBuildProgress live={live} compacting={compacting} label={label} seconds={seconds} />
        </span>
      </div>
      {body ? (
        <GrokBuildReasoningFold open={open} onOpenChange={onOpenChange} seconds={null}>
          {body}
        </GrokBuildReasoningFold>
      ) : null}
    </div>
  )
}
