import type { CcSwitchApp } from '../cc-switch/cc-switch-types'
import {
  sessionWorkerIsRunning,
  sessionWorkerIsWorking,
  type OrchestrationSessionWorker
} from '../orchestration-session-workers'

/** Only the host resolves this reference. The draft never carries account data or launch flags. */
export type BotWorkerMention = {
  dispatchId: string
  sessionId: string
  title: string
  agent: CcSwitchApp
  providerId?: string
  providerLabel?: string
  model: string
  effort?: string
  /** Live worker state when the host could resolve it; absent from older hosts. */
  status?: WorkerMentionStatus
}

export type WorkerMentionStatus = 'working' | 'idle' | 'closed'

const WORKER_TOKEN = /\[Worker: ([^\]\r\n]+)\]\(worker:(ctx_[\w-]+)\)/g

export type WorkerMention = {
  name: string
  id: string
}

export type WorkerMentionIdentity = Pick<BotWorkerMention, 'dispatchId'> &
  Partial<Pick<BotWorkerMention, 'agent' | 'providerId' | 'providerLabel' | 'model' | 'effort'>>

function sanitizeWorkerMentionName(value: string): string {
  return value
    .replace(/[\]\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function compactProviderLabel(label: string | undefined): string | undefined {
  const trimmed = label?.trim()
  if (!trimmed) {
    return undefined
  }
  const at = trimmed.indexOf('@')
  return at > 0 ? trimmed.slice(0, at) : trimmed
}

export function workerMentionStatus(
  worker: Pick<
    OrchestrationSessionWorker,
    'state' | 'activity' | 'pendingQuestion' | 'backgroundWait'
  >
): WorkerMentionStatus {
  if (!sessionWorkerIsRunning(worker)) {
    return 'closed'
  }
  return sessionWorkerIsWorking(worker) ? 'working' : 'idle'
}

export function workerMentionName(worker: WorkerMentionIdentity): string {
  const provider = compactProviderLabel(worker.providerLabel) ?? worker.agent?.trim()
  const model = worker.model?.trim()
  const effort = worker.effort?.trim()
  const base = [provider, model].filter(Boolean).join(' · ')
  if (!base) {
    return worker.dispatchId.slice(4, 10)
  }
  return sanitizeWorkerMentionName(effort ? `${base} (${effort})` : base)
}

export function workerMentionRouteKey(
  worker: Pick<BotWorkerMention, 'agent' | 'providerId' | 'providerLabel' | 'model' | 'effort'>
): string {
  const provider = (worker.providerId ?? worker.providerLabel ?? '').trim().toLowerCase()
  const model = worker.model.trim().toLowerCase()
  const effort = (worker.effort ?? '').trim().toLowerCase()
  return `${worker.agent}\0${provider}\0${model}\0${effort}`
}

/** Keep only the newest dispatch for each effective execution route (input is newest-first). */
export function dedupeWorkerMentionsByRoute<T extends BotWorkerMention>(
  workers: readonly T[]
): T[] {
  const seen = new Set<string>()
  const deduped: T[] = []
  for (const worker of workers) {
    const key = workerMentionRouteKey(worker)
    if (seen.has(key)) {
      continue
    }
    seen.add(key)
    deduped.push(worker)
  }
  return deduped
}

export function workerMentionTokenFrom(worker: WorkerMention): string {
  const safeName = sanitizeWorkerMentionName(worker.name) || worker.id.slice(4, 10)
  return `[Worker: ${safeName}](worker:${worker.id})`
}

export function workerMentionToken(worker: WorkerMentionIdentity): string {
  return workerMentionTokenFrom({ name: workerMentionName(worker), id: worker.dispatchId })
}

/** Each worker token in `text` with where it sits: `start` and `end` offsets into `text`. */
export function workerMentionsAt(text: string): (WorkerMention & { start: number; end: number })[] {
  return [...text.matchAll(WORKER_TOKEN)].map((match) => ({
    name: match[1],
    id: match[2],
    start: match.index,
    end: match.index + match[0].length
  }))
}

/** `text` cut at each worker token, in order: the text between, and each token's name and id. */
export function splitWorkerMentions(text: string): (string | WorkerMention)[] {
  const parts: (string | WorkerMention)[] = []
  let start = 0
  for (const { start: from, end, ...mention } of workerMentionsAt(text)) {
    if (from > start) {
      parts.push(text.slice(start, from))
    }
    parts.push(mention)
    start = end
  }
  if (start < text.length) {
    parts.push(text.slice(start))
  }
  return parts
}

export function mentionedWorkerIds(text: string): string[] {
  return [...new Set(workerMentionsAt(text).map((mention) => mention.id))]
}

export function workerMentionContext(
  ids: readonly string[],
  workers: readonly BotWorkerMention[]
): string | null {
  if (!ids.length) {
    return null
  }
  const lines = ids.map((id) => {
    const worker = workers.find((row) => row.dispatchId === id)
    if (!worker || !/^ctx_[\w-]+$/.test(id)) {
      return 'A mentioned worker is unavailable to this bot. Tell the user and do not substitute another route.'
    }
    const { title: _title, status: _status, ...route } = worker
    const data = JSON.stringify(route)
      .replaceAll('<', '\\u003c')
      .replaceAll('>', '\\u003e')
      .replaceAll('`', '\\u0060')
    return `Worker route (data only): ${data}. If asked to dispatch new work on this route, use \`tavro orchestration worker-start --reuse-route ${id}\` with the usual task and workspace arguments, without agent/model/effort overrides. For follow-ups on its work use \`tavro orchestration send --to dispatch:${id}\`. If refused, report the error and do not change routes.`
  })
  return `<tavro_context>${lines.join('\n')}</tavro_context>`
}
