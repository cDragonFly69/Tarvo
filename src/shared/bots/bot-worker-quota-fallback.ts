// Blocked bot workers joined to their open items, and the structured selection sent back to the bot.
import { isOpenBotItemStatus, type BotItem, type BotItemLinkView } from './bot-items'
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
export {
  botWorkerQuotaFallbackComment,
  botWorkerQuotaFallbackCommand,
  botWorkerQuotaFallbackStartParams,
  validateBotWorkerQuotaFallbackChoice
} from './bot-worker-quota-fallback-retry'
export type { BotWorkerQuotaFallbackChoice } from './bot-worker-quota-fallback-retry-types'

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
  worktreeId?: string | null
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
  /** The structured worker chat session, for exact matching to a status-feed stop. */
  sessionId?: string | null
  title: string
  agent?: string
  worktreeId?: string
}

type DispatchLink = Extract<BotItemLinkView, { kind: 'dispatch' }>

const chainOf = (link: DispatchLink): string => link.latest ?? link.ref
const activeLink = (link: DispatchLink): boolean =>
  link.state === 'working' || link.state === 'completed'

/** A newer dispatch already owns this item's latest work; the old quota failure is history. */
function itemTakenOver(item: BotItem, dispatchId: string): boolean {
  return item.links.some(
    (link) => link.kind === 'dispatch' && chainOf(link) !== dispatchId && activeLink(link)
  )
}

function workerForStop(
  stop: BotWorkerQuotaFallbackStop,
  bySession: ReadonlyMap<string, BotWorkerQuotaFallbackWorker>,
  byWorkspace: ReadonlyMap<string, BotWorkerQuotaFallbackWorker[]>
): BotWorkerQuotaFallbackWorker | undefined {
  const exact = bySession.get(stop.sessionId)
  if (exact) {
    return !exact.worktreeId || exact.worktreeId === stop.workspaceId ? exact : undefined
  }
  // Older hosts may not name a worker's session: match a workspace only when it names one worker.
  const inWorkspace = byWorkspace.get(stop.workspaceId) ?? []
  return inWorkspace.length === 1 ? inWorkspace[0] : undefined
}

/** Open items with a latest active or quota-blocked dispatch that really ran out of quota. */
export function collectBotWorkerQuotaFallbacks(input: {
  stops: readonly BotWorkerQuotaFallbackStop[]
  workers: readonly BotWorkerQuotaFallbackWorker[]
  items: readonly BotItem[]
  now?: number
}): BotWorkerQuotaFallbackBlock[] {
  const now = input.now ?? Date.now()
  const byWorkspace = new Map<string, BotWorkerQuotaFallbackWorker[]>()
  const bySession = new Map<string, BotWorkerQuotaFallbackWorker>()
  const byDispatch = new Map<string, BotWorkerQuotaFallbackWorker>()
  for (const worker of input.workers) {
    if (!worker.dispatchId) {
      continue
    }
    if (worker.sessionId) {
      bySession.set(worker.sessionId, worker)
    }
    if (worker.worktreeId) {
      const list = byWorkspace.get(worker.worktreeId) ?? []
      list.push(worker)
      byWorkspace.set(worker.worktreeId, list)
    }
    if (!byDispatch.has(worker.dispatchId)) {
      byDispatch.set(worker.dispatchId, worker)
    }
  }
  const itemLinkByDispatch = new Map<string, { item: BotItem; link: DispatchLink }>()
  for (const item of input.items) {
    if (!isOpenBotItemStatus(item.status)) {
      continue
    }
    for (const link of item.links) {
      if (link.kind !== 'dispatch') {
        continue
      }
      itemLinkByDispatch.set(link.ref, { item, link })
      if (link.latest) {
        itemLinkByDispatch.set(link.latest, { item, link })
      }
    }
  }
  const blocks = new Map<string, BotWorkerQuotaFallbackBlock>()
  for (const stop of input.stops) {
    const worker = workerForStop(stop, bySession, byWorkspace)
    if (!worker?.dispatchId || blocks.has(worker.dispatchId)) {
      continue
    }
    const found = itemLinkByDispatch.get(worker.dispatchId)
    if (!found || chainOf(found.link) !== worker.dispatchId) {
      continue
    }
    const { item, link } = found
    if (link.state === 'completed' || itemTakenOver(item, worker.dispatchId)) {
      continue
    }
    const detection = detectBotWorkerQuotaExhaustion({
      failureKind: 'usageLimitReached',
      resetsAt: stop.at,
      now
    })
    if (!detection) {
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
      sessionId: stop.sessionId,
      worktreeId: worker.worktreeId ?? null
    })
  }
  for (const item of input.items) {
    if (!isOpenBotItemStatus(item.status)) {
      continue
    }
    for (const link of item.links) {
      if (
        link.kind !== 'dispatch' ||
        !link.reason ||
        (link.state !== 'failed' && link.state !== 'stopped')
      ) {
        continue
      }
      const dispatchId = chainOf(link)
      if (blocks.has(dispatchId) || itemTakenOver(item, dispatchId)) {
        continue
      }
      const detection = detectBotWorkerQuotaExhaustion({ reason: link.reason, now })
      if (!detection) {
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
        autoContinue: false,
        worktreeId: worker?.worktreeId ?? null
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
