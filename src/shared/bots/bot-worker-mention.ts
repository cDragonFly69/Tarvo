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

export function workerMentionName(worker: Pick<BotWorkerMention, 'dispatchId'>): string {
  return worker.dispatchId.slice(4, 10)
}

export function workerMentionToken(worker: BotWorkerMention): string {
  return `[Worker: ${workerMentionName(worker)}](worker:${worker.dispatchId})`
}

export function mentionedWorkerIds(text: string): string[] {
  return [...new Set(Array.from(text.matchAll(WORKER_TOKEN), (match) => match[2]))]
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
