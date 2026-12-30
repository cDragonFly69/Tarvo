// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { subscribeCcSwitchSelection } from '@/hooks/use-cc-switch-providers'
import { subscribeProviderAccountSync } from '@/lib/provider-accounts/provider-account-sync'
import type { Bot } from '../../../../shared/bot-types'
import type { CcSwitchRoute, CcSwitchSelection } from '../../../../shared/cc-switch/cc-switch-types'
import { applyBotLaunchToHomeChat, syncHomeBotLaunchFromSession } from './bot-home-model-sync'

const mocks = vi.hoisted(() => ({
  readHostBots: vi.fn(),
  updateBot: vi.fn(),
  toastError: vi.fn()
}))

vi.mock('@/lib/bot-catalog', () => ({
  readHostBots: (...args: unknown[]) => mocks.readHostBots(...args),
  updateBot: (...args: unknown[]) => mocks.updateBot(...args)
}))

vi.mock('@/lib/provider-accounts/chat-selected-account-follow', () => ({
  followSelectedAccount: async () => {}
}))

vi.mock('sonner', () => ({
  toast: { error: (...args: unknown[]) => mocks.toastError(...args) }
}))

const route: CcSwitchRoute = {
  app: 'codex',
  providerId: `ccs-${'a'.repeat(64)}`,
  model: 'custom-model',
  effort: 'high'
}
const selection: CcSwitchSelection = { route, canChange: true, canChangeOptions: true }
const cleanups: (() => void)[] = []

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) {
    cleanup()
  }
  mocks.readHostBots.mockReset()
  mocks.updateBot.mockReset()
  mocks.toastError.mockReset()
  Reflect.deleteProperty(window, 'api')
})

function captureSync() {
  const selections: [string, CcSwitchSelection][] = []
  const events: unknown[] = []
  cleanups.push(subscribeCcSwitchSelection((sessionId, next) => selections.push([sessionId, next])))
  cleanups.push(subscribeProviderAccountSync((event) => events.push(event)))
  return { selections, events }
}

describe('bot Home Chat model sync', () => {
  it('applies a routed bot launch to its Home Chat and publishes the committed selection', async () => {
    const select = vi.fn(async () => selection)
    Object.defineProperty(window, 'api', {
      configurable: true,
      writable: true,
      value: { ccSwitch: { select } }
    })
    const { selections, events } = captureSync()
    await applyBotLaunchToHomeChat('session-bot', { model: route.model, ccSwitch: route })
    expect(select).toHaveBeenCalledWith({
      sessionId: 'session-bot',
      route,
      modelPicked: true
    })
    expect(selections).toEqual([['session-bot', selection]])
    expect(events).toEqual([{ kind: 'session-route-changed', sessionId: 'session-bot' }])
  })

  it('resets a native model effort to default and leaves the session unchanged on refusal', async () => {
    const select = vi.fn(async () => selection)
    Object.defineProperty(window, 'api', {
      configurable: true,
      writable: true,
      value: { ccSwitch: { select } }
    })
    const { selections } = captureSync()
    await applyBotLaunchToHomeChat('session-bot', { model: 'gpt-6.1-sol' })
    expect(select).toHaveBeenLastCalledWith({
      sessionId: 'session-bot',
      route: null,
      nativeModel: 'gpt-6.1-sol',
      nativeEffort: 'default',
      modelPicked: true
    })
    await applyBotLaunchToHomeChat('session-bot', {
      model: 'gpt-6.1-sol',
      options: { effort: 'medium' }
    })
    expect(select).toHaveBeenLastCalledWith({
      sessionId: 'session-bot',
      route: null,
      nativeModel: 'gpt-6.1-sol',
      nativeEffort: 'medium',
      modelPicked: true
    })
    select.mockRejectedValueOnce(new Error('chat is busy'))
    await expect(applyBotLaunchToHomeChat('session-bot', { model: 'gpt-6.1-sol' })).rejects.toThrow(
      'chat is busy'
    )
    expect(selections).toHaveLength(2)
  })

  it('writes a Home Chat model pick back to the bot that owns the session', async () => {
    const home = {
      id: 'bot-1',
      hostId: 'local',
      agent: 'codex',
      chatSessionId: 'session-bot',
      launch: { model: route.model, ccSwitch: route }
    } as unknown as Bot
    mocks.readHostBots.mockReturnValue([home])
    mocks.updateBot.mockResolvedValue(home)
    await syncHomeBotLaunchFromSession({
      sessionId: 'session-bot',
      app: 'codex',
      model: 'second-model',
      providerId: `ccs-${'b'.repeat(64)}`,
      effort: 'low'
    })
    expect(mocks.updateBot).toHaveBeenCalledWith(home, {
      launch: {
        model: 'second-model',
        ccSwitch: {
          app: 'codex',
          providerId: `ccs-${'b'.repeat(64)}`,
          model: 'second-model',
          effort: 'low'
        }
      }
    })
    mocks.updateBot.mockRejectedValueOnce(new Error('save failed'))
    await syncHomeBotLaunchFromSession({
      sessionId: 'session-bot',
      app: 'codex',
      model: 'custom-model'
    })
    expect(mocks.toastError).toHaveBeenCalledWith('save failed')
  })
})
