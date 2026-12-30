import { useMemo } from 'react'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { recomputeOn } from '@/lib/recompute-on'
import type { BotChatIdentity } from '../../../bots/use-bot-chat-identity'
import type { NativeChatBlock } from '../../../../../../shared/native-chat/native-chat-types'
import {
  formatNativeChatDuration,
  type NativeChatTurnStatus
} from '../../../../../../shared/native-chat/transcript/turns/native-chat-turn-status'
import { nativeChatSettledRunSummary } from '../../tools/runs/native-chat-tool-run-label'
import { NativeChatWorkingStatus } from './NativeChatWorkingStatus'

/** A turn's bar under its prompt: once finished, one line that opens to everything it did. */
export function NativeChatTurnBar({
  bot,
  status,
  steps,
  expanded,
  onToggleExpanded
}: {
  bot?: BotChatIdentity | null
  status: NativeChatTurnStatus
  steps?: readonly NativeChatBlock[]
  expanded: boolean
  onToggleExpanded?: () => void
}): React.JSX.Element | null {
  const t = useTranslate()
  const locale = useIntlLocale()
  const { workedSeconds } = status
  const summary = useMemo(
    () =>
      steps && workedSeconds != null
        ? recomputeOn([t], () =>
            nativeChatSettledRunSummary({
              blocks: steps,
              duration: formatNativeChatDuration(workedSeconds),
              fallback: null,
              locale,
              t
            })
          )
        : undefined,
    [locale, steps, t, workedSeconds]
  )
  return (
    <NativeChatWorkingStatus
      bot={bot}
      startedAt={status.startedAt}
      workedSeconds={workedSeconds}
      verdict={status.verdict}
      summary={summary}
      expanded={expanded}
      onToggleExpanded={onToggleExpanded}
    />
  )
}
