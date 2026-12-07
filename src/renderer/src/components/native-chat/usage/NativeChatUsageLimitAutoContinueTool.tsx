import { Clock } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { UsageLimitToolButton } from './NativeChatUsageLimitRowControls'
import {
  openUsageLimitContinueSetting,
  turnOnUsageLimitAutoContinue,
  type NativeChatUsageLimitAutoContinueState
} from './native-chat-usage-limit-auto-continue-setting'

export function NativeChatUsageLimitAutoContinueTool({
  auto,
  autoTime
}: {
  auto: NativeChatUsageLimitAutoContinueState
  autoTime: string | null
}): React.JSX.Element {
  const t = useTranslate()
  const settingOn = useAppStore(
    (state) => state.settings?.nativeChatAutoContinueAfterUsageLimit === true
  )
  if (auto.kind === 'scheduled') {
    return (
      <UsageLimitToolButton
        label={t(
          'components.native-chat.usageLimitActions.cancelAt',
          "Don't continue at {{time}}",
          { time: autoTime }
        )}
        pressed
        disabled={auto.cancelDisabled}
        onClick={auto.cancel}
      >
        <Clock className="size-3.5" />
      </UsageLimitToolButton>
    )
  }
  // Off with the setting off: the clock turns it on here, and the host schedules this chat. The
  // host also says off for a chat it can't continue while the setting is on; that opens Settings.
  if (auto.kind === 'off' && !settingOn) {
    return (
      <UsageLimitToolButton
        label={t(
          'components.native-chat.usageLimitActions.turnOnAutoContinue',
          'Auto-continue on reset'
        )}
        pressed={false}
        onClick={turnOnUsageLimitAutoContinue}
      >
        <Clock className="size-3.5" />
      </UsageLimitToolButton>
    )
  }
  return (
    <UsageLimitToolButton
      label={
        auto.kind === 'cancelled' || auto.kind === 'failed'
          ? t(
              'components.native-chat.usageLimitActions.wontContinue',
              "Won't continue automatically"
            )
          : t(
              'components.native-chat.usageLimitActions.autoContinueSettings',
              'Auto-continue settings'
            )
      }
      onClick={openUsageLimitContinueSetting}
    >
      <Clock className="size-3.5" />
    </UsageLimitToolButton>
  )
}
