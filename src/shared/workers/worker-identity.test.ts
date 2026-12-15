import { describe, expect, it } from 'vitest'
import {
  formatWorkerElapsed,
  workerElapsedSeconds,
  workerIdentityBadge,
  workerIdentityParts,
  workerIdentitySubtitle,
  workerIdentityTooltip
} from './worker-identity'

describe('worker identity formatting', () => {
  it('formats a running worker with provider, model, effort and elapsed', () => {
    const identity = {
      agent: 'codex',
      provider: 'xsj-1000',
      model: 'gpt-6.3-astra',
      effort: 'max',
      startedAt: 1_000,
      settledAt: null,
      now: 1_000 + 4 * 60_000,
      workspace: 'ui-queued-tray-and-pet-drop',
      task: 'Fix worker identity labels'
    }
    const elapsedSeconds = workerElapsedSeconds(identity)
    expect(elapsedSeconds).toBe(240)
    expect(workerIdentitySubtitle({ ...identity, elapsedSeconds })).toBe(
      'xsj-1000 · gpt-6.3-astra · max · 4m'
    )
    expect(workerIdentityTooltip({ ...identity, elapsedSeconds })).toBe(
      [
        'Fix worker identity labels',
        'xsj-1000 · gpt-6.3-astra · max · 4m',
        'Workspace: ui-queued-tray-and-pet-drop'
      ].join('\n')
    )
  })

  it('keeps launch metadata visible for a freshly started worker', () => {
    expect(
      workerIdentitySubtitle({
        agent: 'codex',
        provider: 'kernex',
        model: 'deepseek-flash',
        effort: 'high',
        elapsedSeconds: 0
      })
    ).toBe('kernex · deepseek-flash · high · 0s')
  })

  it('uses settled time for a finished worker and falls back to the agent name without a route', () => {
    const elapsedSeconds = workerElapsedSeconds({
      startedAt: 1_000,
      settledAt: 1_000 + 3_600_000,
      now: 9_999_999
    })
    expect(elapsedSeconds).toBe(3600)
    expect(
      workerIdentitySubtitle({
        agent: 'claude',
        model: 'sonnet',
        effort: 'medium',
        elapsedSeconds
      })
    ).toBe('Claude · sonnet · medium · 1h')
  })

  it('omits missing fields and placeholder noise', () => {
    expect(
      workerIdentitySubtitle({
        agent: 'codex',
        provider: ' -- ',
        model: 'unknown',
        effort: 'default',
        elapsedSeconds: null
      })
    ).toBe('Codex')
    expect(workerIdentitySubtitle({})).toBe('')
    expect(workerIdentityParts({ provider: 'kernex', effort: 'unknown' })).toEqual({
      provider: 'kernex'
    })
    expect(
      workerIdentityBadge({ provider: 'kernex', model: 'deepseek-flash', effort: 'high' })
    ).toBe('kernex · deepseek-flash · high')
  })

  it('formats compact elapsed durations', () => {
    expect(formatWorkerElapsed(45)).toBe('45s')
    expect(formatWorkerElapsed(125)).toBe('2m')
    expect(formatWorkerElapsed(3600)).toBe('1h')
    expect(formatWorkerElapsed(Number.NaN)).toBeUndefined()
  })

  it('rejects non-positive timestamps instead of computing a 1970 epoch duration', () => {
    expect(workerElapsedSeconds({ startedAt: 0, now: 10_000 })).toBeNull()
    expect(workerElapsedSeconds({ startedAt: -5, settledAt: 10_000 })).toBeNull()
    expect(workerElapsedSeconds({ startedAt: 10_000, settledAt: 0 })).toBeNull()
    expect(workerElapsedSeconds({ startedAt: 10_000, settledAt: -1 })).toBeNull()
    expect(workerElapsedSeconds({ startedAt: 10_000, now: 0 })).toBeNull()
  })
})
