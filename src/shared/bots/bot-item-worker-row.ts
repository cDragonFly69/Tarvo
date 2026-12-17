import type { BotChatTreeWorker } from './bot-chat-tree'
import { botChatTreeWorkerState } from './bot-chat-tree-model'
import {
  sessionWorkerNeverStarted,
  type OrchestrationSessionWorker
} from '../orchestration-session-workers'
import type { BotItemLinkView, BotItemWorkerState } from './bot-items'

const WORKER_STATES: Record<BotItemWorkerState, BotChatTreeWorker['state']> = {
  working: 'running',
  completed: 'done',
  failed: 'failed',
  stopped: 'failed',
  unknown: 'unreachable',
  missing: 'done'
}

/** A linked worker as the chats tree draws its workers; a live record wins over the link snapshot. */
export function botItemWorkerRow(
  link: Extract<BotItemLinkView, { kind: 'dispatch' }>,
  record: OrchestrationSessionWorker | null = null
): BotChatTreeWorker {
  if (record) {
    const state = botChatTreeWorkerState(record)
    return {
      key: link.ref,
      title: record.title || link.title || link.ref,
      state,
      startedAt: record.startedAt,
      ...(state === 'running' && record.backgroundWait ? { waitsOnBackground: true as const } : {}),
      ...(record.settledAt !== null ? { settledAt: record.settledAt } : {}),
      dispatchId: record.dispatchId,
      ...(sessionWorkerNeverStarted(record) ? { neverStarted: true as const } : {}),
      ...(record.agent ? { agent: record.agent } : {}),
      ...(record.summary ? { summary: record.summary } : {}),
      ...(record.handover ? { handover: record.handover } : {}),
      host: record.host
    }
  }
  return {
    key: link.ref,
    title: link.title ?? link.ref,
    state: link.handover ? 'done' : WORKER_STATES[link.state],
    startedAt: link.startedAt ?? 0,
    ...(link.settledAt !== null ? { settledAt: link.settledAt } : {}),
    dispatchId: link.latest ?? link.ref,
    ...(link.neverStarted ? { neverStarted: true as const } : {}),
    ...(link.host ? { hostId: link.host } : {}),
    ...(link.agent ? { agent: link.agent } : {}),
    ...(link.routeProviderId ? { routeProviderId: link.routeProviderId } : {}),
    ...(link.model ? { model: link.model } : {}),
    ...(link.effort ? { effort: link.effort } : {}),
    ...(link.worktreeId ? { worktreeId: link.worktreeId } : {}),
    ...(link.report ? { summary: link.report.subject } : {}),
    ...(link.handover ? { handover: link.handover } : {})
  }
}
