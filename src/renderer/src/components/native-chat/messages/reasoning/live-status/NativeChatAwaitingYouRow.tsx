import { useTranslate } from '@/i18n/use-translate'
import type { NativeChatAwaitingInput } from '../../../../../../../shared/native-chat/transcript/turns/native-chat-terminal-turn'
import { NativeChatLiveGlyph } from './NativeChatLiveGlyph'
import { NativeChatLiveStatusRow } from './NativeChatLiveStatusRow'

/** The turn is paused on the card below, which says what it needs. */
export function NativeChatAwaitingYouRow({
  awaiting
}: {
  awaiting: NativeChatAwaitingInput | null
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div data-native-chat-awaiting-you={awaiting ?? ''}>
      <NativeChatLiveStatusRow
        glyph={<NativeChatLiveGlyph look={{ phase: 'waiting', variant: 'default' }} />}
        label={
          awaiting === 'approval'
            ? t('components.native-chat.status.awaitingApproval', 'Waiting for your approval')
            : awaiting === 'question'
              ? t('components.native-chat.status.awaitingAnswer', 'Waiting for your answer')
              : t('components.native-chat.status.awaitingYou', 'Waiting for you')
        }
        tone="attention"
      />
    </div>
  )
}
