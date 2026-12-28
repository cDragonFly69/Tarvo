// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  recentChatSelection,
  rememberChatSelection
} from '@/lib/agent-session/launch/recent-chat-selection'
import type { Bot } from '../../../../../../../shared/bot-types'
import type { SessionOptionDescriptor } from '../../../../../../../shared/native-chat/input/native-chat-session-options'
import {
  nativeChatBotLaunchSync,
  syncNativeChatBotLaunch
} from './native-chat-option-bot-launch-sync'

const mocks = vi.hoisted(() => ({
  readHostBots: vi.fn(),
  updateBot: vi.fn(),
  toastError: vi.fn()
}))

vi.mock('@/lib/bot-catalog', () => ({
  readHostBots: (...args: unknown[]) => mocks.readHostBots(...args),
  updateBot: (...args: unknown[]) => mocks.updateBot(...args)
}))

vi.mock('sonner', () => ({
  toast: { error: (...args: unknown[]) => mocks.toastError(...args) }
}))

const model: SessionOptionDescriptor = {
  id: 'model',
  label: 'Model',
  category: 'model',
  transport: 'agent-session',
  settable: true,
  valueSource: 'applied',
  kind: {
    type: 'select',
    currentValue: 'gpt-6.1-sol',
    choices: [
      { value: 'gpt-6.1-sol', label: 'GPT-6.1 Sol' },
      { value: 'gpt-6.2-astra', label: 'GPT-6.2 Astra' }
    ]
  }
}
const effort: SessionOptionDescriptor = {
  id: 'effort',
  label: 'Reasoning level',
  category: 'thought_level',
  transport: 'agent-session',
  settable: true,
  valueSource: 'applied',
  kind: {
    type: 'select',
    currentValue: 'high',
    choices: [
      { value: 'low', label: 'low' },
      { value: 'high', label: 'high' },
      { value: 'default', label: 'default' }
    ]
  }
}

afterEach(() => {
  window.localStorage.clear()
  mocks.readHostBots.mockReset()
  mocks.updateBot.mockReset()
  mocks.toastError.mockReset()
})

describe('native Home Chat picks sync back to the bot launch', () => {
  it('keeps remote model changes separate from the local default', async () => {
    const base = { agent: 'codex', route: null, model, options: [model, effort] }
    rememberChatSelection({ agent: 'codex', model: 'gpt-6.1-sol' })
    await syncNativeChatBotLaunch({
      ...base,
      executionHostId: 'runtime:remote',
      change: { kind: 'model', value: 'gpt-6.2-astra' }
    })
    expect(recentChatSelection()?.model).toBe('gpt-6.1-sol')
    expect(recentChatSelection('runtime:remote')).toEqual({
      agent: 'codex',
      model: 'gpt-6.2-astra',
      effort: 'high'
    })
  })

  it('maps native model and effort changes while ignoring routed or non-CC-Switch sessions', () => {
    const base = {
      sessionId: 'bot-session',
      agent: 'codex',
      route: null,
      model,
      options: [model, effort]
    }
    expect(
      nativeChatBotLaunchSync({ ...base, change: { kind: 'model', value: 'gpt-6.2-astra' } })
    ).toEqual({
      sessionId: 'bot-session',
      app: 'codex',
      model: 'gpt-6.2-astra',
      effort: 'high'
    })
    expect(nativeChatBotLaunchSync({ ...base, change: { kind: 'effort', value: 'low' } })).toEqual({
      sessionId: 'bot-session',
      app: 'codex',
      model: 'gpt-6.1-sol',
      effort: 'low'
    })
    expect(
      nativeChatBotLaunchSync({ ...base, change: { kind: 'effort', value: 'default' } })
    ).toEqual({
      sessionId: 'bot-session',
      app: 'codex',
      model: 'gpt-6.1-sol'
    })
    expect(
      nativeChatBotLaunchSync({
        ...base,
        agent: 'antigravity',
        change: { kind: 'model', value: 'gemini-4-neon' }
      })
    ).toEqual({
      sessionId: 'bot-session',
      app: 'antigravity',
      model: 'gemini-4-neon',
      effort: 'high'
    })
    expect(
      nativeChatBotLaunchSync({
        ...base,
        route: {
          app: 'codex',
          providerId: `ccs-${'a'.repeat(64)}`,
          model: 'gpt-6.1-sol'
        },
        change: { kind: 'model', value: 'gpt-6.2-astra' }
      })
    ).toBeUndefined()
    expect(
      nativeChatBotLaunchSync({
        ...base,
        agent: 'dsh',
        change: { kind: 'model', value: 'deepseek-v4-pro' }
      })
    ).toEqual({ sessionId: 'bot-session', app: 'dsh', model: 'deepseek-v4-pro', effort: 'high' })
    expect(
      nativeChatBotLaunchSync({
        ...base,
        agent: 'opencode',
        change: { kind: 'model', value: 'gpt-6.2-astra' }
      })
    ).toBeUndefined()
  })

  it('writes model and effort changes to the owning bot launch when route is null', async () => {
    const home = {
      id: 'bot-1',
      hostId: 'local',
      agent: 'codex',
      chatSessionId: 'bot-session',
      launch: { model: 'gpt-6.1-sol', options: { effort: 'high' } }
    } as unknown as Bot
    mocks.readHostBots.mockReturnValue([home])
    mocks.updateBot.mockResolvedValue(home)
    const base = {
      sessionId: 'bot-session',
      agent: 'codex',
      route: null,
      model,
      options: [model, effort]
    }
    await syncNativeChatBotLaunch({ ...base, change: { kind: 'model', value: 'gpt-6.2-astra' } })
    expect(mocks.updateBot).toHaveBeenLastCalledWith(home, {
      launch: { model: 'gpt-6.2-astra', options: { effort: 'high' } }
    })
    await syncNativeChatBotLaunch({ ...base, change: { kind: 'effort', value: 'low' } })
    expect(mocks.updateBot).toHaveBeenLastCalledWith(home, {
      launch: { model: 'gpt-6.1-sol', options: { effort: 'low' } }
    })
    await syncNativeChatBotLaunch({ ...base, change: { kind: 'effort', value: 'default' } })
    expect(mocks.updateBot).toHaveBeenLastCalledWith(home, {
      launch: { model: 'gpt-6.1-sol' }
    })
    const calls = mocks.updateBot.mock.calls.length
    await syncNativeChatBotLaunch({
      ...base,
      route: { app: 'codex', providerId: `ccs-${'a'.repeat(64)}`, model: 'gpt-6.1-sol' },
      change: { kind: 'model', value: 'gpt-6.2-astra' }
    })
    expect(mocks.updateBot).toHaveBeenCalledTimes(calls)
  })
})
