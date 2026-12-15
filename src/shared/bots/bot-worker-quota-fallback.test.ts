import { describe, expect, it } from 'vitest'
import type { BotItemLinkView } from './bot-items'
import { makeTestBotItem } from './bot-item.test-fixture'
import {
  botWorkerQuotaFallbackComment,
  collectBotWorkerQuotaFallbacks,
  detectBotWorkerQuotaExhaustion
} from './bot-worker-quota-fallback'

const HOUR = 60 * 60 * 1000

const dispatchLink = (ref: string, reason: string | null, latest?: string): BotItemLinkView => ({
  kind: 'dispatch',
  ref,
  latest: latest ?? null,
  title: 'Worker',
  state: 'failed',
  host: null,
  startedAt: 1,
  settledAt: 2,
  report: null,
  reason,
  pr: null
})

describe('detectBotWorkerQuotaExhaustion', () => {
  it('recognizes each provider quota wording', () => {
    expect(
      detectBotWorkerQuotaExhaustion({
        error: 'generating and executing: RESOURCE_EXHAUSTED (code 429): Individual quota reached.'
      })
    ).toMatchObject({ kind: 'quota-exceeded', detail: 'Individual quota reached' })
    expect(
      detectBotWorkerQuotaExhaustion({
        error: '{"error":{"code":"insufficient_quota","message":"You exceeded your current quota"}}'
      })
    ).toMatchObject({ kind: 'insufficient-quota' })
    expect(
      detectBotWorkerQuotaExhaustion({
        error:
          'API Error: Request rejected (429) · All available accounts have exhausted a shared session or weekly usage limit. Earliest reset at 2026-10-15T01:39:59.530Z.'
      })
    ).toMatchObject({ kind: 'usage-limit' })
    expect(
      detectBotWorkerQuotaExhaustion({ error: 'DeepSeek API error: Insufficient Balance' })
    ).toMatchObject({ kind: 'balance-insufficient' })
    expect(
      detectBotWorkerQuotaExhaustion({
        error: "You've hit your usage limit. Try again at 3:05 PM."
      })
    ).toMatchObject({ kind: 'usage-limit' })
  })

  it('reads reset times from provider text and structured limits', () => {
    const reset = Date.parse('2026-10-15T01:39:59.530Z')
    const now = Date.parse('2026-10-15T00:00:00Z')
    expect(
      detectBotWorkerQuotaExhaustion({
        error:
          'All available accounts have exhausted a shared session or weekly usage limit. Earliest reset at 2026-10-15T01:39:59.530Z.',
        now
      })?.resetsAt
    ).toBe(reset)
    const epochMs = 1_760_000_000_000
    expect(
      detectBotWorkerQuotaExhaustion({
        error: 'Claude AI usage limit reached|1760000000',
        now: epochMs - HOUR
      })?.resetsAt
    ).toBe(epochMs)
    expect(
      detectBotWorkerQuotaExhaustion({
        failureKind: 'usageLimitReached',
        usageLimit: { resetsAt: now + 2 * HOUR },
        now
      })?.resetsAt
    ).toBe(now + 2 * HOUR)
  })

  it('ignores ordinary network and 5xx failures', () => {
    for (const error of [
      'fetch failed: ECONNRESET',
      '502 Bad Gateway',
      'read ETIMEDOUT',
      '503 Service Unavailable',
      'stream error: rate limit exceeded',
      'HTTP 429 Too Many Requests'
    ]) {
      expect(detectBotWorkerQuotaExhaustion({ error })).toBeNull()
    }
    expect(
      detectBotWorkerQuotaExhaustion({
        failureKind: 'network',
        error: 'usage limit sensor unreachable'
      })
    ).toBeNull()
  })
})

describe('collectBotWorkerQuotaFallbacks', () => {
  const reset = Date.parse('2026-12-15T12:00:00Z')

  it('joins a usage-limit stop to its worker and item with the original launch', () => {
    const item = makeTestBotItem(7, {
      title: 'Ship billing fix',
      links: [dispatchLink('dispatch-1', null)]
    })
    const blocks = collectBotWorkerQuotaFallbacks({
      stops: [
        {
          sessionId: 'session-1',
          workspaceId: 'wt-1',
          agent: 'claude',
          at: reset,
          auto: false,
          model: 'claude-opus-5-5',
          effort: 'high'
        }
      ],
      workers: [{ dispatchId: 'dispatch-1', title: 'Fix billing', worktreeId: 'wt-1' }],
      items: [item],
      now: reset - HOUR
    })
    expect(blocks).toHaveLength(1)
    expect(blocks[0]).toMatchObject({
      dispatchId: 'dispatch-1',
      itemUid: item.uid,
      itemNumber: 7,
      taskTitle: 'Fix billing',
      itemTitle: 'Ship billing fix',
      agent: 'claude',
      model: 'claude-opus-5-5',
      effort: 'high',
      reasonKind: 'usage-limit',
      resetsAt: reset
    })
  })

  it('picks up quota failure text on item links but ignores non-quota failures', () => {
    const quotaItem = makeTestBotItem(1, {
      title: 'Quota work',
      links: [
        dispatchLink('dispatch-q', 'RESOURCE_EXHAUSTED: Individual quota reached', 'dispatch-q2')
      ]
    })
    const networkItem = makeTestBotItem(2, {
      title: 'Network work',
      links: [dispatchLink('dispatch-n', '502 Bad Gateway')]
    })
    const blocks = collectBotWorkerQuotaFallbacks({
      stops: [],
      workers: [{ dispatchId: 'dispatch-q2', title: 'Quota worker', agent: 'antigravity' }],
      items: [quotaItem, networkItem]
    })
    expect(blocks).toHaveLength(1)
    expect(blocks[0]).toMatchObject({
      dispatchId: 'dispatch-q2',
      itemNumber: 1,
      taskTitle: 'Quota worker',
      agent: 'antigravity',
      reasonKind: 'quota-exceeded'
    })
  })
})

describe('botWorkerQuotaFallbackComment', () => {
  it('sends the exact selected route back to the bot', () => {
    const text = botWorkerQuotaFallbackComment({
      taskTitle: 'Fix billing',
      dispatchId: 'dispatch-1',
      choice: {
        agent: 'codex',
        providerId: 'account:work',
        accountId: 'work',
        providerName: 'Work account',
        accountName: 'Work account',
        model: 'gpt-5.5',
        effort: 'high'
      }
    })
    expect(text).toContain('Fix billing')
    expect(text).toContain('--retry-of dispatch-1')
    expect(text).toContain('--agent codex')
    expect(text).toContain('--model gpt-5.5')
    expect(text).toContain('--effort high')
    expect(text).toContain('Work account')
    expect(text).toContain(
      '[quota-fallback] {"dispatchId":"dispatch-1","agent":"codex","providerId":"account:work","accountId":"work","model":"gpt-5.5","effort":"high"}'
    )
  })
})
