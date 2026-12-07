// The person's own message bubble, for their prompts and anything else they said in the chat.
import { cn } from '@/lib/class-names'
import { useIsAntigravityNativeChat } from '../../native-chat-agent-context'

export function NativeChatUserBubble({
  className,
  children
}: {
  className?: string
  children: React.ReactNode
}): React.JSX.Element {
  const isAntigravity = useIsAntigravityNativeChat()
  return (
    <div
      data-antigravity-user-card={isAntigravity ? 'true' : undefined}
      className={cn(
        isAntigravity
          ? 'max-w-[78%] rounded-2xl border border-[var(--ag-user-border)] bg-[var(--ag-user-surface)] px-4 py-2.5 text-sm text-chat-foreground-strong shadow-2xs'
          : 'max-w-[80%] rounded-xl border border-chat-user-border bg-chat-user-surface px-3.5 py-2.5 text-sm text-chat-foreground-strong',
        className
      )}
    >
      {children}
    </div>
  )
}
