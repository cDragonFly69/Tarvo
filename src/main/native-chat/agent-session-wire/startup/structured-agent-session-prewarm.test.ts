import { describe, expect, it, vi } from 'vitest'
import { createStructuredAgentSessionPrewarmer } from './structured-agent-session-prewarm'
import type { StructuredAgentSessionAttachContext } from '../acquisition/structured-agent-session-attach-context'

vi.mock('./structured-agent-session-agent-start', () => ({
  claimOperationStart: vi.fn()
}))

import { claimOperationStart } from './structured-agent-session-agent-start'

function makeContext(options?: {
  records?: Record<
    string,
    {
      provider?: string
      sleptAt?: number
      options?: Record<string, string>
      ccSwitch?: { route: { provider: string; model: string; effort?: string } }
    }
  >
  sessions?: Record<string, { child?: { close?: boolean } | null }>
  flights?: Record<string, unknown>
  agents?: {
    definition: (agent: string) => {
      restingOptions: { acceptsKey: (key: string) => boolean }
      optionIntent?: { refuse?: () => null }
    } | null
  }
}): StructuredAgentSessionAttachContext {
  const records = options?.records ?? { 'sess-1': { provider: 'claude' } }
  const sessions = new Map(Object.entries(options?.sessions ?? {}))
  const flights = new Map(Object.entries(options?.flights ?? {}))
  return {
    sessions,
    runtimeState: {
      startFlights: {
        get: (id: string) => flights.get(id)
      }
    },
    deps: {
      agents: options?.agents,
      store: {
        getRecord: (id: string) => records[id] ?? null
      }
    }
  } as unknown as StructuredAgentSessionAttachContext
}

describe('createStructuredAgentSessionPrewarmer', () => {
  it('starts an eligible idle session and skips duplicate in-flight calls', async () => {
    let resolveStart!: (value: { ok: true }) => void
    vi.mocked(claimOperationStart).mockImplementationOnce(
      async () =>
        ({
          outcome: new Promise<{ ok: true }>((resolve) => {
            resolveStart = resolve
          })
        }) as never
    )

    const prewarmer = createStructuredAgentSessionPrewarmer({
      attachContext: () => makeContext(),
      serialize: async (_id, task) => task(),
      trackStart: (promise) => promise,
      isDisposed: () => false,
      now: () => 1_000
    })

    const first = await prewarmer.prewarm('sess-1')
    expect(first).toEqual({ status: 'started' })
    expect(prewarmer.inFlightCount()).toBe(1)

    const duplicate = await prewarmer.prewarm('sess-1')
    expect(duplicate).toEqual({ status: 'in-flight' })

    resolveStart({ ok: true })
    await Promise.resolve()
    await Promise.resolve()
    expect(prewarmer.inFlightCount()).toBe(0)
  })

  it('returns already-warm when a live child exists and respects capacity cap', async () => {
    const prewarmer = createStructuredAgentSessionPrewarmer({
      attachContext: () =>
        makeContext({
          records: { 'sess-1': {}, 'sess-2': {} },
          sessions: {
            'sess-1': { child: { close: false } },
            'sess-3': { child: { close: false } }
          }
        }),
      serialize: async (_id, task) => task(),
      trackStart: (promise) => promise,
      isDisposed: () => false,
      now: () => 1_000,
      maxLiveChildren: 2
    })

    expect(await prewarmer.prewarm('sess-1')).toEqual({ status: 'already-warm' })
    expect(await prewarmer.prewarm('sess-2')).toEqual({ status: 'skipped', reason: 'capacity' })
  })

  it('skips asleep, deleted, and disposed sessions and cools down after failure', async () => {
    let nowMs = 10_000
    vi.mocked(claimOperationStart).mockResolvedValueOnce({
      outcome: Promise.resolve({ ok: false })
    } as never)

    const prewarmer = createStructuredAgentSessionPrewarmer({
      attachContext: () =>
        makeContext({
          records: {
            'sess-1': {},
            'sess-asleep': { sleptAt: 123 }
          }
        }),
      serialize: async (_id, task) => task(),
      trackStart: (promise) => promise,
      isDisposed: () => false,
      now: () => nowMs,
      failureCooldownMs: 60_000
    })

    expect(await prewarmer.prewarm('sess-asleep')).toEqual({
      status: 'skipped',
      reason: 'ineligible'
    })
    expect(await prewarmer.prewarm('sess-deleted')).toEqual({
      status: 'skipped',
      reason: 'ineligible'
    })

    expect(await prewarmer.prewarm('sess-1')).toEqual({ status: 'started' })
    await Promise.resolve()
    await Promise.resolve()

    nowMs += 5_000
    expect(await prewarmer.prewarm('sess-1')).toEqual({ status: 'skipped', reason: 'cooldown' })
  })

  it('forwards startup options so prewarm matches the next send signature', async () => {
    vi.mocked(claimOperationStart).mockResolvedValueOnce({
      outcome: Promise.resolve({ ok: true })
    } as never)

    const prewarmer = createStructuredAgentSessionPrewarmer({
      attachContext: () => makeContext(),
      serialize: async (_id, task) => task(),
      trackStart: (promise) => promise,
      isDisposed: () => false,
      now: () => 1_000
    })

    const outcome = await prewarmer.prewarm('sess-1', {
      model: 'claude-sonnet-4-6',
      effort: 'high'
    })
    expect(outcome).toEqual({ status: 'started' })
    expect(claimOperationStart).toHaveBeenLastCalledWith(
      expect.anything(),
      'sess-1',
      'trusted-local:prewarm',
      { model: 'claude-sonnet-4-6', effort: 'high' }
    )
  })

  it('merges persisted record options and respects ccSwitchRoute pinning and refusal', async () => {
    vi.mocked(claimOperationStart).mockResolvedValue({
      outcome: Promise.resolve({ ok: true })
    } as never)

    const agents = {
      definition: () => ({
        restingOptions: { acceptsKey: () => true },
        optionOverrides: () => null
      })
    }

    const prewarmer = createStructuredAgentSessionPrewarmer({
      attachContext: () =>
        makeContext({
          agents: agents as never,
          records: {
            'sess-persisted': {
              provider: 'claude',
              options: { personality: 'concise', interactionMode: 'plan', fastMode: 'true' }
            },
            'sess-routed': {
              provider: 'claude',
              options: { personality: 'concise' },
              ccSwitch: {
                route: {
                  provider: 'deepseek',
                  model: 'deepseek-reasoner',
                  effort: 'high'
                }
              }
            }
          }
        }),
      serialize: async (_id, task) => task(),
      trackStart: (promise) => promise,
      isDisposed: () => false,
      now: () => 1_000
    })

    expect(await prewarmer.prewarm('sess-persisted', { model: 'claude-sonnet-4-6' })).toEqual({
      status: 'started'
    })
    expect(claimOperationStart).toHaveBeenLastCalledWith(
      expect.anything(),
      'sess-persisted',
      'trusted-local:prewarm',
      {
        personality: 'concise',
        interactionMode: 'plan',
        fastMode: 'true',
        model: 'claude-sonnet-4-6'
      }
    )

    // Conflicting model against ccSwitchRoute must be refused (skipped ineligible)
    expect(await prewarmer.prewarm('sess-routed', { model: 'claude-opus-4-6' })).toEqual({
      status: 'skipped',
      reason: 'ineligible'
    })

    // Matching ccSwitchRoute preserves pinned model + effort + persisted personality
    expect(await prewarmer.prewarm('sess-routed')).toEqual({ status: 'started' })
    expect(claimOperationStart).toHaveBeenLastCalledWith(
      expect.anything(),
      'sess-routed',
      'trusted-local:prewarm',
      {
        personality: 'concise',
        model: 'deepseek-reasoner',
        effort: 'high',
        fastMode: 'false'
      }
    )
  })
})
