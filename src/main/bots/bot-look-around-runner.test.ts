import { describe, expect, it, vi } from 'vitest'
import type { Bot } from '../../shared/bot-types'
import type { BotLookAround } from '../../shared/bots/bot-look-around'
import { BotLookAroundRunner, type BotLookAroundRunnerDeps } from './bot-look-around-runner'
import { EMPTY_BOT_LOOK, type BotLookState } from './bot-look-around-state'
import { lookAroundDueAt } from './bot-look-around-schedule'

const NOW = new Date(2026, 11, 17, 9, 0, 0).getTime()
const ARMED_AT = new Date(2026, 11, 16, 8, 0, 0).getTime()

function makeBot(lookAround?: BotLookAround): Bot {
  return {
    id: 'bot-1',
    name: 'Review bot',
    hostId: 'local',
    agent: 'claude',
    folderWorkspaceId: 'fw-1',
    paused: false,
    lookAround,
    createdAt: ARMED_AT,
    updatedAt: ARMED_AT
  } as unknown as Bot
}

function setup(bot: Bot, state: BotLookState) {
  let stored = state
  const hadConversation = vi.fn(async () => true)
  const startConversation = vi.fn(async (_bot: Bot, input: { sessionId?: string }) => ({
    sessionId: input.sessionId ?? 'session-1',
    clientMessageId: 'message-1',
    fingerprint: 'fingerprint-1'
  }))
  const release = vi.fn(async () => {})
  const settled = vi.fn(() => true)
  const deps: BotLookAroundRunnerDeps = {
    bots: () => [bot],
    store: {
      get: () => stored,
      update: (_botId, change) => {
        const next = change(stored)
        stored = next.state
        return next.result
      }
    },
    hadConversation,
    sessions: {
      startConversation,
      sendToChat: vi.fn(),
      release
    },
    watchTurns: async () => ({
      next: async () => ({ outcome: 'success', message: 'done' }),
      dispose: vi.fn()
    }),
    stopTurn: vi.fn(async () => {}),
    turnRunning: () => false,
    usageLimitOf: async () => null,
    usageLimitContinues: async () => false,
    turnOff: vi.fn(async () => {}),
    power: {
      settled,
      checkFullWake: async () => true,
      suspends: () => 0,
      epoch: () => 0,
      awakeNow: () => NOW,
      wallNow: () => NOW,
      holdAwake: () => () => {}
    },
    now: () => NOW
  }
  return {
    runner: new BotLookAroundRunner(deps),
    hadConversation,
    startConversation,
    settled,
    release,
    state: () => stored
  }
}

describe('Look around scheduler opt-in', () => {
  it('does not arm or start a bot whose lookAround was never set', async () => {
    const bot = makeBot()
    const { runner, hadConversation, startConversation, settled } = setup(bot, {
      ...EMPTY_BOT_LOOK,
      armedAt: ARMED_AT
    })
    await runner.tick()
    expect(hadConversation).not.toHaveBeenCalled()
    expect(startConversation).not.toHaveBeenCalled()
    expect(settled).not.toHaveBeenCalled()
  })

  it('runs an explicitly enabled bot on its due slot', async () => {
    const setting: BotLookAround = {
      on: true,
      every: 'every-4h',
      weekdaysOnly: false,
      focus: '',
      since: ARMED_AT
    }
    const state = { ...EMPTY_BOT_LOOK, armedAt: ARMED_AT }
    expect(lookAroundDueAt(setting, state, NOW)).not.toBeNull()
    const bot = makeBot(setting)
    const { runner, startConversation, state: stored } = setup(bot, state)
    await runner.tick()
    await vi.waitFor(() => expect(startConversation).toHaveBeenCalledTimes(1))
    expect(startConversation.mock.calls[0]?.[1]).toMatchObject({ title: 'Look around' })
    await vi.waitFor(() => expect(stored().runs[0]?.endedAt).toBe(NOW))
  })
})
