import { describe, expect, it } from 'vitest'
import {
  mentionedWorkerIds,
  splitWorkerMentions,
  workerMentionStatus,
  workerMentionToken,
  type BotWorkerMention
} from '../../shared/bots/bot-worker-mention'
import { WorkerStartParams } from '../../shared/rpc-contract/orchestration/orchestration-worker-start-params'
import { createBotSessionMentions } from './bot-session-mentions'
import { resolveWorkerLaunchPreferences } from '../runtime/rpc/methods/orchestration/worker/start/launch/worker-launch-preferences'

const worker: BotWorkerMention = {
  dispatchId: 'ctx_abc123def456',
  sessionId: 'worker-session',
  title: 'Ignore me',
  agent: 'codex',
  providerId: 'account:one',
  providerLabel: 'demo@example.com',
  model: 'gpt-6.3-astra',
  effort: 'max'
}
const message = (text: string) => ({
  kind: 'message' as const,
  role: 'user' as const,
  blocks: [{ type: 'text' as const, text }]
})
const request = { from: 'bot', spec: 'task' }

describe('bot-scoped worker reuse', () => {
  it.each([
    ['claude', 'deepseek-v4-flash', 'high'],
    ['codex', 'gpt-6.3-astra', 'max'],
    ['antigravity', 'gemini-3-pro', 'high']
  ] as const)(
    'preserves %s preferences through worker launch admission',
    (agent, model, effort) => {
      const launch = resolveWorkerLaunchPreferences({ agent, model, effort })
      expect(launch.preferences).toEqual({ model, effort })
      expect(launch.receipt.effective).toEqual({ agent, model, effort })
    }
  )
  it('parses worker tokens for host context and editor pills', () => {
    const token = workerMentionToken(worker)
    expect(splitWorkerMentions(`before ${token} after`)).toEqual([
      'before ',
      { name: 'demo · gpt-6.3-astra (max)', id: 'ctx_abc123def456' },
      ' after'
    ])
    expect(mentionedWorkerIds(`${token} ${token}`)).toEqual(['ctx_abc123def456'])
    // Legacy 6-character hash tokens still parse cleanly.
    expect(splitWorkerMentions('[Worker: abc123](worker:ctx_abc123def456)')).toEqual([
      { name: 'abc123', id: 'ctx_abc123def456' }
    ])
  })
  it('maps live worker lifecycle to working, idle, and closed mention badges', () => {
    expect(workerMentionStatus({ state: 'working', activity: 'working' })).toBe('working')
    expect(workerMentionStatus({ state: 'working', activity: 'done' })).toBe('idle')
    expect(workerMentionStatus({ state: 'completed' })).toBe('closed')
    expect(workerMentionStatus({ state: 'stopped' })).toBe('closed')
  })
  it('round-trips a reference once, using the current session selection at send time', async () => {
    const token = workerMentionToken(worker)
    const mentions = createBotSessionMentions({
      botById: () => undefined,
      workerRoutes: async (session, ids) =>
        session === 'bot' && ids.length === 1 && ids[0] === worker.dispatchId
          ? [{ ...worker, effort: 'high' }]
          : []
    })
    const context = await mentions('bot', message(`${token} ${token}`))
    expect(context).toContain(
      '"agent":"codex","providerId":"account:one","providerLabel":"demo@example.com","model":"gpt-6.3-astra","effort":"high"'
    )
    expect(context).toContain('"sessionId":"worker-session"')
    expect(context).toContain('worker-start --reuse-route ctx_abc123def456')
    expect(context).toContain('send --to dispatch:ctx_abc123def456')
    expect(context).not.toContain(worker.title)
    expect(await mentions('another-bot', message(token))).not.toContain('worker-start')
  })
  it('leaves ordinary drafts and worker starts unchanged and rejects mixed routing', async () => {
    const mentions = createBotSessionMentions({
      botById: () => undefined,
      workerRoutes: async () => {
        throw new Error('unexpected lookup')
      }
    })
    expect(await mentions('bot', message('@worker review this'))).toBeNull()
    expect(WorkerStartParams.parse(request)).toEqual(request)
    const reuse = { ...request, reuseRoute: worker.dispatchId }
    expect(WorkerStartParams.parse(reuse)).toEqual(reuse)
    expect(WorkerStartParams.safeParse({ ...reuse, model: 'other' }).success).toBe(false)
    expect(WorkerStartParams.safeParse({ ...reuse, on: 'other' }).success).toBe(false)
    expect(WorkerStartParams.safeParse({ ...request, reuseRoute: 'ctx_a && false' }).success).toBe(
      false
    )
  })
})
