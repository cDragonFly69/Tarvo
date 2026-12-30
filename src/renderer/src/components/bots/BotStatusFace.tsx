import { cn } from '@/lib/class-names'
import { BotAvatar } from './BotAvatar'
import type { ListedBotFact } from './use-listed-bot-facts'

/** A bot's picture with one corner dot: orange waits on the user, green is working. */
export function BotStatusFace({
  fact,
  className
}: {
  fact: ListedBotFact
  className?: string
}): React.JSX.Element {
  const working = fact.own === 'working' || fact.own === 'monitoring' || fact.activeWorkerCount > 0
  return (
    <span className="relative inline-flex shrink-0">
      <BotAvatar bot={fact.bot} className={className} />
      {fact.attention || working ? (
        <span
          aria-hidden
          data-bot-face-status={fact.attention ? 'needs-you' : 'working'}
          className={cn(
            'absolute -right-0.5 -bottom-0.5 size-2 rounded-full ring-2 ring-background',
            fact.attention ? 'bg-agent-question' : 'bg-status-success'
          )}
        />
      ) : null}
    </span>
  )
}
