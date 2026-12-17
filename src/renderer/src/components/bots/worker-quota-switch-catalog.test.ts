import { describe, expect, it } from 'vitest'
import type { Translate } from '@/i18n/use-translate'
import { createEmptyRateLimitState } from '../../../../shared/agent-usage/rate-limits/rate-limit-state-factory'
import type { BotWorkerQuotaFallbackBlock } from '../../../../shared/bots/bot-worker-quota-fallback'
import {
  decideWorkerQuotaSwitch,
  rankWorkerQuotaCandidates,
  workerQuotaCandidateAvailable
} from '../../../../shared/bots/worker-quota-switch'
import { getDefaultSettings } from '../../../../shared/tavro-profiles/constants'
import { buildWorkerQuotaSwitchCatalog } from './worker-quota-switch-catalog'

const t = ((_key: string, fallback = '') => fallback) as unknown as Translate
const RESET = Date.parse('2026-12-17T15:00:00Z')

const block: BotWorkerQuotaFallbackBlock = {
  id: 'quota:ctx_codex:s1',
  dispatchId: 'ctx_codex',
  itemUid: 'uid-1',
  itemNumber: 1,
  taskTitle: 'Fix billing',
  workerTitle: 'Fix billing',
  itemTitle: 'Ship billing fix',
  agent: 'codex',
  providerLabel: 'Work account',
  model: 'gpt-5.5',
  effort: 'high',
  reasonKind: 'quota-exceeded',
  reasonDetail: 'Individual quota reached',
  resetsAt: RESET,
  autoContinue: false
}

const codexWork = {
  id: 'account:work',
  name: 'Work account',
  current: true,
  authentication: 'official' as const,
  subscription: true as const,
  models: [{ id: 'gpt-5.5', label: 'GPT-5.5', reasoningLevels: ['low', 'high'] }]
}

const antigravityMain = {
  id: 'antigravity-account:ag-main',
  name: 'Antigravity Main',
  current: true,
  authentication: 'official' as const,
  subscription: true as const,
  models: [{ id: 'gemini-4-neon', label: 'Gemini 4 Neon', reasoningLevels: ['low', 'high'] }]
}

function rateLimits() {
  return {
    ...createEmptyRateLimitState(),
    antigravity: {
      provider: 'antigravity' as const,
      session: { usedPercent: 10, windowMinutes: 300, resetsAt: RESET, resetDescription: null },
      weekly: { usedPercent: 20, windowMinutes: 10_080, resetsAt: RESET, resetDescription: null },
      updatedAt: 1,
      error: null,
      status: 'ok' as const
    }
  }
}

describe('buildWorkerQuotaSwitchCatalog', () => {
  it('keeps another engine active account out of current when Codex is exhausted', () => {
    const catalog = buildWorkerQuotaSwitchCatalog({
      block,
      ccProviders: { codex: [codexWork], antigravity: [antigravityMain] },
      officialModels: {},
      rateLimits: rateLimits(),
      settings: getDefaultSettings('/tmp'),
      loading: false,
      error: '',
      t
    })
    expect(catalog.blockId).toBe(block.id)
    const codexCandidate = catalog.candidates.find(
      (candidate) => candidate.key === 'codex:account:work'
    )
    expect(codexCandidate?.current).toBe(true)
    const antigravityCandidate = catalog.candidates.find(
      (candidate) => candidate.key === 'antigravity:antigravity-account:ag-main'
    )
    expect(antigravityCandidate).toBeDefined()
    expect(antigravityCandidate?.current).toBeUndefined()
    expect(workerQuotaCandidateAvailable(antigravityCandidate!)).toBe(true)
    expect(antigravityCandidate?.quota).toEqual(
      expect.arrayContaining([expect.objectContaining({ remainingPercent: 90 })])
    )

    const quick = rankWorkerQuotaCandidates({
      blockAgent: block.agent,
      candidates: catalog.candidates
    }).filter((candidate) => !candidate.current && workerQuotaCandidateAvailable(candidate))
    expect(quick.map((candidate) => candidate.key)).toContain(
      'antigravity:antigravity-account:ag-main'
    )

    expect(
      decideWorkerQuotaSwitch({
        policy: 'auto',
        blockAgent: block.agent,
        candidates: catalog.candidates
      })
    ).toMatchObject({
      action: 'handover',
      reason: 'fallback-route',
      candidate: { key: 'antigravity:antigravity-account:ag-main' }
    })
  })
})
