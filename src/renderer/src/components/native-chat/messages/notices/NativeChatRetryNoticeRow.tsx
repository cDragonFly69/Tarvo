import { RefreshCw } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import type { NativeChatTextBlock } from '../../../../../../shared/native-chat/native-chat-types'
import { nativeChatProviderDisplayName } from './native-chat-provider-failure-view'

/** A transient retry line: one quiet status row that disappears once the turn moves on. */
export function NativeChatRetryNoticeRow({
  block,
  agentName
}: {
  block: NativeChatTextBlock
  agentName?: string
}): React.JSX.Element {
  const t = useTranslate()
  const retry = block.failure?.retry
  const attempt = retry?.attempt
  const maxRetries = retry?.maxRetries
  const provider = nativeChatProviderDisplayName(
    agentName,
    block.providerFrame?.provider,
    t('components.native-chat.providerFailure.defaultProvider', 'Provider')
  )
  const text =
    attempt !== undefined && maxRetries !== undefined && maxRetries >= attempt
      ? t(
          'components.native-chat.retryNotice.reconnectingAttempt',
          'Reconnecting to {{provider}} (attempt {{attempt}}/{{maxRetries}})…',
          { provider, attempt, maxRetries }
        )
      : attempt !== undefined
        ? t(
            'components.native-chat.retryNotice.reconnectingAttemptNoMax',
            'Reconnecting to {{provider}} (attempt {{attempt}})…',
            { provider, attempt }
          )
        : t('components.native-chat.retryNotice.reconnecting', 'Reconnecting to {{provider}}…', {
            provider
          })
  return (
    <div
      data-native-chat-retry-row=""
      role="status"
      aria-live="polite"
      className="flex min-w-0 items-center gap-2 text-sm text-chat-foreground-faint"
    >
      <RefreshCw aria-hidden="true" className="size-3.5 shrink-0 animate-spin" />
      <span className="min-w-0 [overflow-wrap:anywhere]">{text}</span>
    </div>
  )
}
