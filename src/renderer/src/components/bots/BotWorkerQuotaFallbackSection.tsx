// The quota fallback cards shown at the top of a bot's Activity panel while a worker waits on quota.
import { useState } from 'react'
import type {
  BotWorkerQuotaFallbackBlock,
  BotWorkerQuotaFallbackChoice
} from '../../../../shared/bots/bot-worker-quota-fallback'
import { BotWorkerQuotaFallbackCard } from './BotWorkerQuotaFallbackCard'

/** The Needs-You inputs a quota-blocked worker adds to a bot's asks. */
export type BotQuotaFallbackNeedsYou = {
  quotaFallbacks?: readonly BotWorkerQuotaFallbackBlock[]
  onQuotaFallback?: (
    block: BotWorkerQuotaFallbackBlock,
    choice: BotWorkerQuotaFallbackChoice
  ) => Promise<void>
}

export function BotWorkerQuotaFallbackSection({
  blocks,
  onConfirm
}: {
  blocks: readonly BotWorkerQuotaFallbackBlock[]
  onConfirm: (
    block: BotWorkerQuotaFallbackBlock,
    choice: BotWorkerQuotaFallbackChoice
  ) => Promise<void>
}): React.JSX.Element | null {
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(new Set())
  const visible = blocks.filter((block) => !dismissed.has(block.id))
  if (visible.length === 0) {
    return null
  }
  return (
    <div className="flex flex-col gap-2" data-bot-quota-fallbacks="">
      {visible.map((block) => (
        <BotWorkerQuotaFallbackCard
          key={block.id}
          block={block}
          onConfirm={(choice) => onConfirm(block, choice)}
          onDismiss={(id) =>
            setDismissed((current) => (current.has(id) ? current : new Set(current).add(id)))
          }
        />
      ))}
    </div>
  )
}
