// The quota fallback cards shown in a bot's Needs you group while a worker waits on quota.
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
  onQuotaFallbackDismiss?: (blockId: string) => void
}

export function BotWorkerQuotaFallbackSection({
  blocks,
  onConfirm,
  onDismiss
}: {
  blocks: readonly BotWorkerQuotaFallbackBlock[]
  onConfirm: (
    block: BotWorkerQuotaFallbackBlock,
    choice: BotWorkerQuotaFallbackChoice
  ) => Promise<void>
  onDismiss?: (blockId: string) => void
}): React.JSX.Element | null {
  if (blocks.length === 0) {
    return null
  }
  return (
    <div className="flex flex-col gap-2" data-bot-quota-fallbacks="">
      {blocks.map((block) => (
        <BotWorkerQuotaFallbackCard
          key={block.id}
          block={block}
          onConfirm={(choice) => onConfirm(block, choice)}
          {...(onDismiss ? { onDismiss } : {})}
        />
      ))}
    </div>
  )
}
