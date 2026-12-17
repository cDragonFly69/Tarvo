import { describe, expect, it, vi } from 'vitest'
import { withUsageLimitArm } from './structured-agent-session-usage-limit-arm'
import { StructuredAgentSessionUsageLimitContinue } from './structured-agent-session-usage-limit-continue'
import type { UsageLimitContinueDeps } from './structured-agent-session-usage-limit-continue-deps'

function service(input: {
  cut: {
    turnItemId: string
    resetsAt: number
    turnEndedAt: number
    chain: number
  } | null
}) {
  const cancelUsageLimitContinue = vi.fn(async () => ({}))
  const publish = vi.fn()
  const deps = {
    host: {
      store: {
        cancelUsageLimitContinue,
        getRecord: () => null,
        hostId: 'local',
        listVisibleSessionIds: () => [],
        listBackgroundSessionIds: () => [],
        isSessionTabVisible: () => false,
        isSessionInBackground: () => false
      },
      usageLimitAutoContinue: {
        isEnabled: () => false,
        subscribe: () => () => {},
        isWorkspaceAsleep: () => false
      },
      logger: { warn: vi.fn() }
    },
    sessions: new Map(),
    readSavedCut: async () => input.cut,
    readLoadedCut: async () => null,
    serialize: async <T>(_id: string, run: () => Promise<T>) => run(),
    send: vi.fn(),
    publish,
    now: () => 1000
  } as unknown as UsageLimitContinueDeps
  return {
    continueService: withUsageLimitArm(new StructuredAgentSessionUsageLimitContinue(deps)),
    cancelUsageLimitContinue,
    publish
  }
}

describe('StructuredAgentSessionUsageLimitContinue.arm', () => {
  it('writes an explicit continue choice for the current cut and publishes it', async () => {
    const { continueService, cancelUsageLimitContinue, publish } = service({
      cut: { turnItemId: 'turn-1', resetsAt: 1_900_000_000_000, turnEndedAt: 1, chain: 0 }
    })
    await expect(continueService.arm('chat-1')).resolves.toEqual({
      armed: true,
      resetsAt: 1_900_000_000_000
    })
    expect(cancelUsageLimitContinue).toHaveBeenCalledWith('chat-1', {
      turnItemId: 'turn-1',
      resetsAt: 1_900_000_000_000,
      cancelled: false
    })
    expect(publish).toHaveBeenCalledWith('chat-1')
  })

  it('does not write anything when the chat has no cut', async () => {
    const { continueService, cancelUsageLimitContinue, publish } = service({ cut: null })
    await expect(continueService.arm('chat-none')).resolves.toEqual({ armed: false })
    expect(cancelUsageLimitContinue).not.toHaveBeenCalled()
    expect(publish).not.toHaveBeenCalled()
  })
})
