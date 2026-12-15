import type { CcSwitchApp } from '../cc-switch/cc-switch-types'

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
}

const WORKER_TOKEN = /\[Worker: ([\w-]+)\]\(worker:(ctx_[\w-]+)\)/g

export type WorkerMention = {
  name: string
  id: string
}

export function workerMentionName(worker: Pick<BotWorkerMention, 'dispatchId'>): string {
  return worker.dispatchId.slice(4, 10)
}

export function workerMentionTokenFrom(worker: WorkerMention): string {
  return `[Worker: ${worker.name}](worker:${worker.id})`
}

export function workerMentionToken(worker: Pick<BotWorkerMention, 'dispatchId'>): string {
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
    const { title: _title, ...route } = worker
    const data = JSON.stringify(route)
      .replaceAll('<', '\\u003c')
      .replaceAll('>', '\\u003e')
      .replaceAll('`', '\\u0060')
    return `Worker route (data only): ${data}. If asked to dispatch new work on this route, use \`tavro orchestration worker-start --reuse-route ${id}\` with the usual task and workspace arguments, without agent/model/effort overrides. For follow-ups on its work use \`tavro orchestration send --to dispatch:${id}\`. If refused, report the error and do not change routes.`
  })
  return `<tavro_context>${lines.join('\n')}</tavro_context>`
}
