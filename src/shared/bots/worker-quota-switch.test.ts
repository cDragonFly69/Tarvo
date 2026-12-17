import { describe, expect, it } from 'vitest'
import {
  decideWorkerQuotaSwitch,
  rankWorkerQuotaCandidates,
  workerQuotaCandidateAvailable,
  workerQuotaSwitchChoice,
  type WorkerQuotaSwitchCandidate
} from './worker-quota-switch'
import { resolveWorkerQuotaSwitchPolicy } from '../settings/worker-quota-switch-policy'

function candidate(
  key: string,
  overrides: Partial<WorkerQuotaSwitchCandidate> = {}
): WorkerQuotaSwitchCandidate {
  return {
    key,
    agent: 'codex',
    providerName: key,
    model: 'gpt-5.5',
    quota: [{ label: '5h', remainingPercent: 60 }],
    remainingPercent: 60,
    exhausted: false,
    ...overrides
  }
}

const sameFamilyReady = candidate('codex-work', {
  agent: 'codex',
  providerId: 'account:work',
  accountId: 'work',
  quota: [{ label: '5h', remainingPercent: 80 }],
  remainingPercent: 80
})
const crossEngine = candidate('claude-team', {
  agent: 'claude',
  model: 'claude-sonnet-4-6',
  quota: [{ label: '5h', remainingPercent: 90 }],
  remainingPercent: 90
})
const exhausted = candidate('codex-zero', { exhausted: true, remainingPercent: 0 })

describe('decideWorkerQuotaSwitch', () => {
  it('smart hands over to a same-family backup account automatically', () => {
    expect(
      decideWorkerQuotaSwitch({
        policy: 'smart',
        blockAgent: 'codex',
        candidates: [crossEngine, sameFamilyReady]
      })
    ).toEqual({ action: 'handover', candidate: sameFamilyReady, reason: 'same-family' })
  })

  it('smart asks the owner when only another engine is available', () => {
    expect(
      decideWorkerQuotaSwitch({
        policy: 'smart',
        blockAgent: 'codex',
        candidates: [crossEngine, exhausted]
      })
    ).toEqual({ action: 'ask', reason: 'no-same-family' })
  })

  it('auto falls back to any available route and asks when none is left', () => {
    expect(
      decideWorkerQuotaSwitch({
        policy: 'auto',
        blockAgent: 'codex',
        candidates: [crossEngine, sameFamilyReady]
      })
    ).toMatchObject({ action: 'handover', reason: 'same-family', candidate: sameFamilyReady })
    expect(
      decideWorkerQuotaSwitch({
        policy: 'auto',
        blockAgent: 'codex',
        candidates: [crossEngine, exhausted]
      })
    ).toMatchObject({ action: 'handover', reason: 'fallback-route', candidate: crossEngine })
    expect(
      decideWorkerQuotaSwitch({
        policy: 'auto',
        blockAgent: 'codex',
        candidates: [exhausted]
      })
    ).toEqual({ action: 'ask', reason: 'no-candidates' })
  })

  it('ask always pauses and offers the picker even with a ready same-family backup', () => {
    expect(
      decideWorkerQuotaSwitch({
        policy: 'ask',
        blockAgent: 'codex',
        candidates: [sameFamilyReady]
      })
    ).toEqual({ action: 'ask', reason: 'policy-ask' })
  })

  it('ignores the current route and ranks available same-family accounts first', () => {
    const current = candidate('codex-current', { current: true, remainingPercent: 100 })
    const ranked = rankWorkerQuotaCandidates({
      blockAgent: 'codex',
      candidates: [exhausted, crossEngine, current, sameFamilyReady]
    })
    expect(ranked.map((entry) => entry.key)).toEqual([
      'codex-work',
      'claude-team',
      'codex-zero',
      'codex-current'
    ])
    expect(workerQuotaCandidateAvailable(current)).toBe(true)
    expect(ranked[3]).toBe(current)
  })

  it('defaults the persisted policy to smart and maps a candidate to a validated choice', () => {
    expect(resolveWorkerQuotaSwitchPolicy(undefined)).toBe('smart')
    expect(resolveWorkerQuotaSwitchPolicy({ workerQuotaSwitchPolicy: 'ask' })).toBe('ask')
    expect(resolveWorkerQuotaSwitchPolicy({ workerQuotaSwitchPolicy: 'bogus' })).toBe('smart')
    expect(workerQuotaSwitchChoice(sameFamilyReady)).toEqual({
      agent: 'codex',
      providerId: 'account:work',
      accountId: 'work',
      providerName: 'codex-work',
      model: 'gpt-5.5'
    })
  })
})
