// The quota switch cards shown in a bot's Needs you group while a worker waits on quota.
import type {
  BotWorkerQuotaFallbackBlock,
  BotWorkerQuotaFallbackChoice
} from '../../../../shared/bots/bot-worker-quota-fallback'
import { BotWorkerQuotaFallbackCard } from './BotWorkerQuotaFallbackCard'
import type { WorkerQuotaSwitchResult } from './worker-quota-switch-actions'

/** The Needs-You inputs a quota-blocked worker adds to a bot's asks. */
export type BotQuotaFallbackNeedsYou = {
  quotaFallbacks?: readonly BotWorkerQuotaFallbackBlock[]
  onQuotaFallback?: (
    block: BotWorkerQuotaFallbackBlock,
    choice: BotWorkerQuotaFallbackChoice
  ) => Promise<void>
  onQuotaFallbackWait?: (
    block: BotWorkerQuotaFallbackBlock
  ) => Promise<WorkerQuotaSwitchResult | void>
  onQuotaFallbackStop?: (block: BotWorkerQuotaFallbackBlock) => Promise<void>
  onQuotaFallbackDismiss?: (blockId: string) => void
}

export function BotWorkerQuotaFallbackSection({
  blocks,
  onConfirm,
  onWait,
  onStop,
  onDismiss
}: {
  blocks: readonly BotWorkerQuotaFallbackBlock[]
  onConfirm: (
    block: BotWorkerQuotaFallbackBlock,
    choice: BotWorkerQuotaFallbackChoice
  ) => Promise<void>
  onWait?: (block: BotWorkerQuotaFallbackBlock) => Promise<WorkerQuotaSwitchResult | void>
  onStop?: (block: BotWorkerQuotaFallbackBlock) => Promise<void>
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
          {...(onWait ? { onWait } : {})}
          {...(onStop ? { onStop } : {})}
          {...(onDismiss ? { onDismiss } : {})}
        />
      ))}
    </div>
  )
}
