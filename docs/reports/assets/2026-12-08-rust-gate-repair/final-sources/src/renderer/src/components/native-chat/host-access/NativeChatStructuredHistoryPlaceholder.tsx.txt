import type { ComponentProps } from 'react'
import { NativeChatEmptyPane } from './NativeChatEmptyPane'
import { NativeChatEmptyState } from './NativeChatEmptyState'
import { NativeChatLoadingCue } from './NativeChatLoadingCue'
import type {
  NativeChatViewState,
  structuredChatHistoryPhase
} from '../session/status/native-chat-view-state'
import type { StructuredAgentSessionReadFailureNotice } from '../messages/notices/structured-agent-session-read-failure-notice'

export function NativeChatStructuredHistoryPlaceholder({
  state,
  historyPhase,
  readFailure,
  ...emptyPane
}: ComponentProps<typeof NativeChatEmptyPane> & {
  state: NativeChatViewState['kind']
  historyPhase: ReturnType<typeof structuredChatHistoryPhase>
  readFailure: StructuredAgentSessionReadFailureNotice | null
}) {
  if (state === 'loading' || (state === 'error' && !readFailure)) {
    return historyPhase !== 'unread' ? <NativeChatLoadingCue /> : null
  }
  if (state === 'error') {
    return (
      <NativeChatEmptyState
        kind="error"
        retrying={!readFailure?.final}
        {...(readFailure?.named ? { headline: readFailure.text } : {})}
      />
    )
  }
  return <NativeChatEmptyPane {...emptyPane} />
}
