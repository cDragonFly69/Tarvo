// Blocked bot workers joined to their items, and the structured selection sent back to the bot.
import type { BotItem } from './bot-items'
import {
  detectBotWorkerQuotaExhaustion,
  type BotWorkerQuotaKind
} from './bot-worker-quota-detection'

export {
  detectBotWorkerQuotaExhaustion,
  type BotWorkerQuotaDetection,
  type BotWorkerQuotaDetectionInput,
  type BotWorkerQuotaKind
} from './bot-worker-quota-detection'

/** A blocked worker to show in the bot panel, joined to its item. */
export type BotWorkerQuotaFallbackBlock = {
  id: string
  dispatchId: string
  itemUid: string
  itemNumber: number
  taskTitle: string
  workerTitle: string | null
  itemTitle: string
  agent: string | null
  /** Provider or account label when known, such as the stopped session's provider. */
  providerLabel: string | null
  model: string | null
  effort: string | null
  reasonKind: BotWorkerQuotaKind
  reasonDetail: string
  resetsAt?: number
  autoContinue: boolean
  sessionId?: string
}

export type BotWorkerQuotaFallbackStop = {
  sessionId: string
  workspaceId: string
  name?: string | null
  agent: string
  at: number
  auto: boolean
  model?: string
  effort?: string
}

export type BotWorkerQuotaFallbackWorker = {
  dispatchId?: string
  title: string
  agent?: string
  worktreeId?: string
}

/** The selection the owner picked and the bot is asked to continue with. */
export type BotWorkerQuotaFallbackChoice = {
  agent: string
  providerId?: string
  accountId?: string
  model: string
  effort?: string
  providerName?: string
  accountName?: string
}

/** Every live usage-limit stop and item-linked quota failure that can be continued on an item. */
export function collectBotWorkerQuotaFallbacks(input: {
  stops: readonly BotWorkerQuotaFallbackStop[]
  workers: readonly BotWorkerQuotaFallbackWorker[]
  items: readonly BotItem[]
  now?: number
}): BotWorkerQuotaFallbackBlock[] {
  const now = input.now ?? Date.now()
  const byWorkspace = new Map<string, BotWorkerQuotaFallbackWorker>()
  const byDispatch = new Map<string, BotWorkerQuotaFallbackWorker>()
  for (const worker of input.workers) {
    if (!worker.dispatchId) {
      continue
    }
    if (worker.worktreeId && !byWorkspace.has(worker.worktreeId)) {
      byWorkspace.set(worker.worktreeId, worker)
    }
    if (!byDispatch.has(worker.dispatchId)) {
      byDispatch.set(worker.dispatchId, worker)
    }
  }
  const itemByDispatch = new Map<string, BotItem>()
  for (const item of input.items) {
    for (const link of item.links) {
      if (link.kind !== 'dispatch') {
        continue
      }
      itemByDispatch.set(link.ref, item)
      if (link.latest) {
        itemByDispatch.set(link.latest, item)
      }
    }
  }
  const blocks = new Map<string, BotWorkerQuotaFallbackBlock>()
  for (const stop of input.stops) {
    const worker = byWorkspace.get(stop.workspaceId)
    if (!worker?.dispatchId) {
      continue
    }
    const item = itemByDispatch.get(worker.dispatchId)
    if (!item) {
      continue
    }
    const detection = detectBotWorkerQuotaExhaustion({
      failureKind: 'usageLimitReached',
      resetsAt: stop.at,
      now
    })
    if (!detection || blocks.has(worker.dispatchId)) {
      continue
    }
    blocks.set(worker.dispatchId, {
      id: `quota:${worker.dispatchId}:${stop.sessionId}`,
      dispatchId: worker.dispatchId,
      itemUid: item.uid,
      itemNumber: item.number,
      taskTitle: worker.title || item.title,
      workerTitle: worker.title || null,
      itemTitle: item.title,
      agent: stop.agent || worker.agent || null,
      providerLabel: stop.agent || worker.agent || null,
      model: stop.model ?? null,
      effort: stop.effort ?? null,
      reasonKind: detection.kind,
      reasonDetail: detection.detail,
      ...(detection.resetsAt !== undefined ? { resetsAt: detection.resetsAt } : {}),
      autoContinue: stop.auto,
      sessionId: stop.sessionId
    })
  }
  for (const item of input.items) {
    for (const link of item.links) {
      if (link.kind !== 'dispatch' || !link.reason) {
        continue
      }
      const detection = detectBotWorkerQuotaExhaustion({ reason: link.reason, now })
      if (!detection) {
        continue
      }
      const dispatchId = link.latest ?? link.ref
      if (blocks.has(dispatchId) || blocks.has(link.ref)) {
        continue
      }
      const worker = byDispatch.get(dispatchId) ?? byDispatch.get(link.ref)
      blocks.set(dispatchId, {
        id: `quota:${dispatchId}`,
        dispatchId,
        itemUid: item.uid,
        itemNumber: item.number,
        taskTitle: worker?.title || item.title,
        workerTitle: worker?.title || null,
        itemTitle: item.title,
        agent: worker?.agent ?? null,
        providerLabel: worker?.agent ?? null,
        model: null,
        effort: null,
        reasonKind: detection.kind,
        reasonDetail: detection.detail,
        ...(detection.resetsAt !== undefined ? { resetsAt: detection.resetsAt } : {}),
        autoContinue: false
      })
    }
  }
  return [...blocks.values()].sort(
    (a, b) =>
      (a.resetsAt ?? Number.POSITIVE_INFINITY) - (b.resetsAt ?? Number.POSITIVE_INFINITY) ||
      a.itemNumber - b.itemNumber ||
      a.id.localeCompare(b.id)
  )
}

function cleanField(value: string, max: number): string {
  let out = ''
  for (const ch of value) {
    const code = ch.codePointAt(0) ?? 0
    out += code < 32 || code === 127 ? ' ' : ch
  }
  return out.replace(/\s+/g, ' ').trim().slice(0, max)
}

/** The owner comment that wakes the bot's chat and says exactly how to continue the worker. */
export function botWorkerQuotaFallbackComment(input: {
  taskTitle: string
  dispatchId: string | null
  choice: BotWorkerQuotaFallbackChoice
}): string {
  const { choice } = input
  const task = cleanField(input.taskTitle, 200) || 'the stopped worker'
  const dispatchId = input.dispatchId ? cleanField(input.dispatchId, 128) : null
  const agent = cleanField(choice.agent, 64)
  const model = cleanField(choice.model, 512)
  const effort = choice.effort ? cleanField(choice.effort, 32) : undefined
  const providerId = choice.providerId ? cleanField(choice.providerId, 256) : undefined
  const accountId = choice.accountId ? cleanField(choice.accountId, 256) : undefined
  const providerName = choice.providerName ? cleanField(choice.providerName, 200) : undefined
  const accountName = choice.accountName ? cleanField(choice.accountName, 200) : undefined
  const retryFlags = [
    dispatchId ? `--retry-of ${dispatchId}` : null,
    `--agent ${agent}`,
    `--model ${model}`,
    effort ? `--effort ${effort}` : null
  ]
    .filter(Boolean)
    .join(' ')
  return [
    `Quota fallback for worker "${task}"${dispatchId ? ` (dispatch:${dispatchId})` : ''}: continue the work now with the settings below instead of waiting for the original quota to reset.`,
    ...(providerId || providerName
      ? [
          `- Provider: ${providerName ?? providerId}${providerId ? ` (providerId: ${providerId})` : ''}`
        ]
      : []),
    ...(accountId || accountName
      ? [`- Account: ${accountName ?? accountId}${accountId ? ` (accountId: ${accountId})` : ''}`]
      : []),
    `- Agent: ${agent}`,
    `- Model: ${model}`,
    ...(effort ? [`- Effort: ${effort}`] : []),
    `Retry the failed dispatch with \`tavro orchestration worker-start ${retryFlags}\` (select the provider/account above if it differs from the default) and do not ask me to repeat the configuration.`,
    `[quota-fallback] ${JSON.stringify({
      dispatchId,
      agent,
      ...(providerId ? { providerId } : {}),
      ...(accountId ? { accountId } : {}),
      model,
      ...(effort ? { effort } : {})
    })}`
  ].join('\n')
}
