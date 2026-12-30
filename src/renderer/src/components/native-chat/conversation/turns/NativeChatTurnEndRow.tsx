import { useContext } from 'react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import {
  formatNativeChatDuration,
  type NativeChatTurnStatus
} from '../../../../../../shared/native-chat/transcript/turns/native-chat-turn-status'
import { NativeChatTurnControlsContext } from '../../messages/actions/native-chat-turn-controls-context'

/** How a turn that did not finish ended, under the last thing it did, with the way to go on. */
export function NativeChatTurnEndRow({
  status,
  latest
}: {
  status: NativeChatTurnStatus
  /** Only the conversation's newest turn can go on. */
  latest: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const { resume } = useContext(NativeChatTurnControlsContext)
  const words =
    status.verdict === 'cancellation'
      ? t('components.native-chat.status.youStopped', 'You stopped it')
      : status.verdict === 'superseded'
        ? t('components.native-chat.status.replaced', 'Interrupted by a newer message')
        : t('components.native-chat.status.didNotFinish', "Didn't finish")
  return (
    <div
      className="flex min-h-7 flex-wrap items-center gap-x-3 gap-y-1 text-chat-summary text-chat-foreground-faint"
      data-native-chat-turn-end={status.verdict}
    >
      <span className="tabular-nums">
        {status.workedSeconds == null
          ? words
          : t('components.native-chat.status.endedAfter', '{{words}} · {{duration}}', {
              words,
              duration: formatNativeChatDuration(status.workedSeconds)
            })}
      </span>
      {latest && resume ? (
        <Button
          variant="outline"
          size="xs"
          disabled={resume.disabled}
          aria-busy={resume.pending}
          onClick={resume.run}
        >
          {t('components.native-chat.status.continue', 'Continue')}
        </Button>
      ) : null}
    </div>
  )
}
