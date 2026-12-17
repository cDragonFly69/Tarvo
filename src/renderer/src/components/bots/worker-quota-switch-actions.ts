// Real backend calls behind every quota switch card action: handover, wait or stop.
import { callBotRpc, botRefKey, type BotRef } from '@/lib/bot-hosts'
import type {
  BotWorkerQuotaFallbackBlock,
  BotWorkerQuotaFallbackChoice
} from '../../../../shared/bots/bot-worker-quota-fallback'
import { createNonSecureContextUuid } from '../../../../shared/identifiers/non-secure-context-uuid'

export type WorkerQuotaSwitchAction = 'handover' | 'wait' | 'stop'

export type WorkerQuotaSwitchResult = {
  action: WorkerQuotaSwitchAction
  dispatchId?: string | null
  previousDispatchId?: string
  handover?: unknown
  alreadyHandedOver?: boolean
  wokeBot?: boolean
  state?: string
  ok?: boolean
  eventId?: string | null
  scheduled?: boolean
  resetsAt?: number
  sessionId?: string
  reason?: string
}

const autoClaims = new Set<string>()

/** Claims one automatic handover per blocked worker across every mounted card/watcher. */
export function claimWorkerQuotaAutoSwitch(blockId: string): boolean {
  if (autoClaims.has(blockId)) {
    return false
  }
  autoClaims.add(blockId)
  return true
}

export function workerQuotaSwitchRequestKey(
  block: BotWorkerQuotaFallbackBlock,
  action: WorkerQuotaSwitchAction,
  choice?: BotWorkerQuotaFallbackChoice
): string {
  return [
    block.id,
    block.itemUid,
    block.dispatchId,
    action,
    choice?.agent ?? '',
    choice?.providerId ?? '',
    choice?.accountId ?? '',
    choice?.model ?? '',
    choice?.effort ?? ''
  ].join('\n')
}

export async function callWorkerQuotaSwitch(
  bot: BotRef,
  block: BotWorkerQuotaFallbackBlock,
  input: {
    action: WorkerQuotaSwitchAction
    choice?: BotWorkerQuotaFallbackChoice
    automatic?: boolean
    requestId: string
  }
): Promise<WorkerQuotaSwitchResult> {
  return callBotRpc<WorkerQuotaSwitchResult>(bot, 'bots.items.owner.quotaSwitch', {
    botId: bot.id,
    item: block.itemUid,
    dispatchId: block.dispatchId,
    ...(block.worktreeId ? { worktreeId: block.worktreeId } : {}),
    taskTitle: block.taskTitle,
    requestId: input.requestId,
    action: input.action,
    ...(input.automatic ? { automatic: true } : {}),
    ...(input.choice
      ? {
          choice: {
            agent: input.choice.agent,
            model: input.choice.model,
            ...(input.choice.providerId ? { providerId: input.choice.providerId } : {}),
            ...(input.choice.accountId ? { accountId: input.choice.accountId } : {}),
            ...(input.choice.effort ? { effort: input.choice.effort } : {}),
            ...(input.choice.providerName ? { providerName: input.choice.providerName } : {}),
            ...(input.choice.accountName ? { accountName: input.choice.accountName } : {})
          }
        }
      : {})
  })
}

export function newWorkerQuotaSwitchRequestId(): string {
  return createNonSecureContextUuid()
}

export function quotaSwitchDismissKey(bot: BotRef): string {
  return botRefKey(bot)
}
