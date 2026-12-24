// The person's own message bubble, for their prompts and anything else they said in the chat.
import { cn } from '@/lib/class-names'
import { useIsAntigravityNativeChat, useIsGrokNativeChat } from '../../native-chat-agent-context'

export function NativeChatUserBubble({
  className,
  children
}: {
  className?: string
  children: React.ReactNode
}): React.JSX.Element {
  const isAntigravity = useIsAntigravityNativeChat()
  const isGrok = useIsGrokNativeChat()
  return (
    <div
      data-antigravity-user-card={isAntigravity ? 'true' : undefined}
      data-grok-user-bubble={isGrok ? 'true' : undefined}
      className={cn(
        isAntigravity
          ? 'max-w-[78%] rounded-2xl border border-[var(--ag-user-border)] bg-[var(--ag-user-surface)] px-4 py-2.5 text-sm text-chat-foreground-strong shadow-2xs'
          : isGrok
            ? 'max-w-[80%] rounded-[17px] border border-black/[0.08] bg-white px-[14px] py-[10px] text-sm leading-relaxed text-chat-foreground-strong shadow-[0_1px_2px_rgb(15_23_42/0.06)] dark:border-white/10 dark:bg-[#2a2d33] dark:shadow-[0_1px_2px_rgb(0_0_0/0.35)]'
            : 'max-w-[80%] rounded-xl border border-chat-user-border bg-chat-user-surface px-3.5 py-2.5 text-sm text-chat-foreground-strong',
        className
      )}
    >
      {children}
    </div>
  )
}
