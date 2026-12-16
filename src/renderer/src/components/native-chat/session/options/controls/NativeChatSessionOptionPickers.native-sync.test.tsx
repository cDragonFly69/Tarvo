// @vitest-environment happy-dom
import { act, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Bot } from '../../../../../../../shared/bot-types'
import type { CcSwitchRoute } from '../../../../../../../shared/cc-switch/cc-switch-types'
import type { SessionOptionDescriptor } from '../../../../../../../shared/native-chat/input/native-chat-session-options'
import type { NativeChatSessionOptionPopoverProps } from './native-chat-session-option-popover-props'
import { NativeChatSessionOptionPickers } from './NativeChatSessionOptionPickers'

const mocks = vi.hoisted(() => ({
  readHostBots: vi.fn(),
  updateBot: vi.fn(),
  toastError: vi.fn(),
  route: { current: null as CcSwitchRoute | null }
}))

vi.mock('@/lib/bot-catalog', () => ({
  readHostBots: (...args: unknown[]) => mocks.readHostBots(...args),
  updateBot: (...args: unknown[]) => mocks.updateBot(...args)
}))

vi.mock('sonner', () => ({
  toast: { error: (...args: unknown[]) => mocks.toastError(...args) }
}))

vi.mock('./use-native-chat-cc-switch', () => ({
  useNativeChatCcSwitch: () => ({
    app: 'codex',
    currentClientApp: 'codex',
    available: true,
    providers: [],
    selection: { route: mocks.route.current, canChange: true, canChangeOptions: true },
    error: null,
    busy: false,
    refresh: () => {},
    select: vi.fn(),
    startChat: vi.fn()
  })
}))

let popoverProps: NativeChatSessionOptionPopoverProps | undefined
vi.mock('./NativeChatSessionOptionPopover', () => ({
  NativeChatSessionOptionPopover: (props: NativeChatSessionOptionPopoverProps) => {
    popoverProps = props
    return null
  }
}))

const snapshot: SessionOptionDescriptor[] = [
  {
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
  },
  {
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
        { value: 'high', label: 'high' }
      ]
    }
  }
]
const effortDescriptor = snapshot[1]!
const home = {
  id: 'bot-1',
  hostId: 'local',
  agent: 'codex',
  chatSessionId: 'bot-session',
  launch: { model: 'gpt-6.1-sol', options: { effort: 'high' } }
} as unknown as Bot

function renderPickers(setOption = vi.fn(async () => ({ snapshot }))) {
  return render(
    <NativeChatSessionOptionPickers
      surface={{
        getSnapshot: () => snapshot,
        subscribe: () => () => {},
        setOption,
        invokeAction: async () => ({ snapshot })
      }}
      snapshot={snapshot}
      isWorking={false}
      localSessionId="bot-session"
      agent="codex"
    />
  )
}

beforeEach(() => {
  mocks.readHostBots.mockReturnValue([home])
  mocks.updateBot.mockResolvedValue(home)
  mocks.route.current = null
  popoverProps = undefined
})

afterEach(() => {
  mocks.readHostBots.mockReset()
  mocks.updateBot.mockReset()
  mocks.toastError.mockReset()
})

describe('native option pickers sync route-null Home Chat picks', () => {
  it('writes model and effort picks back to the bot launch when route is null', async () => {
    const setOption = vi.fn(async () => ({ snapshot }))
    const view = renderPickers(setOption)
    await waitFor(() => expect(popoverProps).toBeDefined())
    await act(async () => {
      await popoverProps!.onPickModel('gpt-6.2-astra')
    })
    expect(setOption).toHaveBeenCalledWith('model', 'gpt-6.2-astra')
    expect(mocks.updateBot).toHaveBeenLastCalledWith(home, {
      launch: { model: 'gpt-6.2-astra', options: { effort: 'high' } }
    })
    mocks.updateBot.mockClear()
    act(() => {
      popoverProps!.onSet(effortDescriptor, 'low')
    })
    await waitFor(() =>
      expect(mocks.updateBot).toHaveBeenLastCalledWith(home, {
        launch: { model: 'gpt-6.1-sol', options: { effort: 'low' } }
      })
    )
    expect(setOption).toHaveBeenCalledWith('effort', 'low')
    view.unmount()
  })

  it('does not overwrite a routed bot launch from the native picker callbacks', async () => {
    mocks.route.current = {
      app: 'codex',
      providerId: `ccs-${'a'.repeat(64)}`,
      model: 'gpt-6.1-sol'
    }
    const setOption = vi.fn(async () => ({ snapshot }))
    const view = renderPickers(setOption)
    await waitFor(() => expect(popoverProps).toBeDefined())
    await act(async () => {
      await popoverProps!.onPickModel('gpt-6.1-sol')
    })
    act(() => {
      popoverProps!.onSet(effortDescriptor, 'low')
    })
    await waitFor(() => expect(setOption).toHaveBeenCalledWith('effort', 'low'))
    expect(mocks.updateBot).not.toHaveBeenCalled()
    view.unmount()
  })
})
