import { ArrowUp } from 'lucide-react'
import { useContext } from 'react'
import type { NativeChatMessage } from '../../../../../../shared/native-chat/native-chat-types'
import { NativeChatMessageDetailsContext } from './native-chat-message-details-context'
import { NativeChatMessageMenu } from './NativeChatMessageMenu'
import { NativeChatMessageUsage } from '../../usage/NativeChatMessageUsage'
import { cn } from '../../../../lib/class-names'
import { useTranslate } from '../../../../i18n/use-translate'
import { NativeChatCopyButton } from './NativeChatCopyButton'
import { NativeChatMessageTimestamp } from '../rows/NativeChatMessageTimestamp'
import { withoutNativeChatVisualDirectiveLines } from '../../../../../../shared/native-chat/visuals/native-chat-visual-directive'

export function NativeChatAgentControls({
  message,
  markdown,
  timestamp,
  onScrollToTop,
  action,
  className
}: {
  message?: Pick<NativeChatMessage, 'id' | 'model' | 'provider' | 'usage'>
  markdown: string
  timestamp: number | null
  onScrollToTop: () => void
  /** A row action of its own, drawn beside Copy (Fork). */
  action?: React.ReactNode
  className?: string
}): React.JSX.Element {
  const t = useTranslate()
  const details = useContext(NativeChatMessageDetailsContext)
  const usage = message
    ? (details?.usage.get(message.id) ??
      (message.usage
        ? {
            scope: 'last-request' as const,
            tokens: message.usage,
            ...(message.model ? { model: message.model } : {}),
            ...(message.provider ? { provider: message.provider } : {})
          }
        : undefined))
    : undefined
  return (
    // Row chrome, not transcript: find skips it. The row owns a minimum gap above it, so every answer
    // gets at least this much: it collapses with the last block's bottom margin, and a larger one wins.
    <div
      data-native-chat-find-skip
      className={cn('mt-1 flex min-w-0 flex-wrap items-center gap-x-1 gap-y-0.5', className)}
    >
      {/* A visual line means nothing pasted outside Tavro, so the copy leaves it out. An image-only
          response has nothing to copy, so it has no Copy. */}
      {markdown.length > 0 ? (
        <NativeChatCopyButton
          text={withoutNativeChatVisualDirectiveLines(markdown)}
          className="size-8 [&>svg]:size-4"
        />
      ) : null}
      {action}
      <button
        type="button"
        onClick={onScrollToTop}
        aria-label={t('components.native-chat.scrollMessageToTop', 'Scroll this message to top')}
        title={t('components.native-chat.scrollMessageToTop', 'Scroll this message to top')}
        className="icon-control flex size-8 shrink-0 items-center justify-center rounded-md text-chat-foreground-faint transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ArrowUp className="size-4" />
      </button>
      {message ? (
        <>
          <NativeChatMessageUsage usage={usage} model={message.model} provider={message.provider} />
          <NativeChatMessageMenu
            messageId={message.id}
            onReply={
              details && markdown
                ? () => details.reply(withoutNativeChatVisualDirectiveLines(markdown))
                : undefined
            }
          />
        </>
      ) : null}
      <NativeChatMessageTimestamp timestamp={timestamp} />
    </div>
  )
}
