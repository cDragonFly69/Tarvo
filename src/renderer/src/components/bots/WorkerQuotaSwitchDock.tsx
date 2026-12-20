// The quota switch card anchored above the composer of the worker or bot chat it belongs to.
import type { Bot } from '../../../../shared/bot-types'
import { useBotNow } from './use-bot-now'
import { BotWorkerQuotaFallbackCard } from './BotWorkerQuotaFallbackCard'

export function WorkerQuotaSwitchDock({
  bot,
  sessionId
}: {
  bot: Bot | null
  sessionId: string | null | undefined
}): React.JSX.Element | null {
  const now = useBotNow(bot)
  if (!bot || !sessionId) {
    return null
  }
  const block = now.quotaFallbacks.find((candidate) => candidate.sessionId === sessionId)
  if (!block) {
    return null
  }
  return (
    <div data-worker-quota-switch-dock="" className="mb-2.5 w-full">
      <BotWorkerQuotaFallbackCard
        block={block}
        className="mx-0"
        onConfirm={(choice) => now.submitQuotaFallback(block, choice)}
        onWait={now.waitQuotaFallback}
        onStop={now.stopQuotaFallback}
        onDismiss={now.dismissQuotaFallback}
      />
    </div>
  )
}
