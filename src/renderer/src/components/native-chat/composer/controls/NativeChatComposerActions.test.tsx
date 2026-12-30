// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useAppStore } from '@/store'
import { getDefaultSettings } from '../../../../../../shared/tavro-profiles/constants'
import type {
  SessionOptionDescriptor,
  SessionOptionsSurface
} from '../../../../../../shared/native-chat/input/native-chat-session-options'
import { NativeChatComposerActions } from './NativeChatComposerActions'

const snapshot: SessionOptionDescriptor[] = [
  {
    id: 'model',
    label: 'Model',
    category: 'model',
    transport: 'agent-session',
    valueSource: 'applied',
    settable: true,
    kind: {
      type: 'select',
      currentValue: 'gpt-6',
      choices: [{ value: 'gpt-6', label: 'GPT-6' }]
    }
  },
  {
    id: 'effort',
    label: 'Effort',
    category: 'thought_level',
    transport: 'agent-session',
    valueSource: 'applied',
    settable: true,
    kind: {
      type: 'select',
      currentValue: 'high',
      choices: [
        { value: 'low', label: 'Low' },
        { value: 'high', label: 'High' }
      ]
    }
  },
  {
    id: 'permissionMode',
    label: 'Permissions',
    category: 'mode',
    transport: 'agent-session',
    valueSource: 'applied',
    settable: true,
    kind: {
      type: 'select',
      currentValue: 'ask',
      choices: [
        { value: 'ask', label: 'Ask for approval' },
        { value: 'accept-edits', label: 'Accept edits' },
        { value: 'auto', label: 'Approve for me' },
        { value: 'full-access', label: 'Full access' }
      ]
    }
  }
]

const setOption = vi.fn(async () => ({ snapshot }))
const surface: SessionOptionsSurface = {
  getSnapshot: () => snapshot,
  subscribe: () => () => {},
  setOption,
  invokeAction: async () => ({ snapshot })
}

const translationControl = (
  <button type="button" data-testid="translation-toggle">
    Translate
  </button>
)

const noop = (): void => {}

function renderActions(
  overrides: Partial<React.ComponentProps<typeof NativeChatComposerActions>> = {}
) {
  return render(
    <TooltipProvider>
      <NativeChatComposerActions
        attachDisabled={false}
        dictationDisabled={false}
        sendDisabled={false}
        isWorking={false}
        isDictating={false}
        isDictationHoldMode={false}
        onAttach={noop}
        onDictationToggle={noop}
        onDictationHoldStart={noop}
        onDictationHoldEnd={noop}
        onSend={noop}
        onStop={noop}
        translationControl={translationControl}
        sessionOptionsSurface={surface}
        sessionOptionsSnapshot={snapshot}
        agent="codex"
        {...overrides}
      />
    </TooltipProvider>
  )
}

afterEach(() => {
  cleanup()
  setOption.mockClear()
})

describe('NativeChatComposerActions toolbar layout', () => {
  it('places permissions and translation beside + and keeps model, dictation and send on the right', async () => {
    useAppStore.setState({
      settings: { ...getDefaultSettings('/fixture'), uiLanguage: 'en' }
    })
    const { container } = renderActions()
    const attach = container.querySelector<HTMLElement>('[data-composer-control="attach"]')!
    const model = container.querySelector<HTMLElement>('[data-composer-control="model"]')!
    const permissions = container.querySelector<HTMLElement>(
      '[data-composer-control="permissions"]'
    )!
    const translation = container.querySelector<HTMLElement>(
      '[data-composer-control="translation"]'
    )!
    const dictation = container.querySelector<HTMLElement>('[data-composer-control="dictation"]')!
    const leading = attach.parentElement!
    const trailing = model.parentElement!

    expect(trailing).not.toBe(leading)
    expect(leading.contains(permissions)).toBe(true)
    expect(leading.contains(translation)).toBe(true)
    expect(translation.querySelector('button')).not.toBeNull()
    expect(dictation.querySelector('button')).not.toBeNull()
    expect(trailing.contains(model)).toBe(true)
    expect(trailing.contains(dictation)).toBe(true)
    expect(
      [...leading.querySelectorAll<HTMLElement>(':scope > [data-composer-control]')].map(
        (node) => node.dataset.composerControl
      )
    ).toEqual(['attach', 'permissions', 'translation'])
    expect(
      [...trailing.querySelectorAll<HTMLElement>(':scope > [data-composer-control]')].map(
        (node) => node.dataset.composerControl
      )
    ).toEqual(['model', 'dictation'])
    expect(attach.nextElementSibling).toBe(permissions)
    expect(permissions.nextElementSibling).toBe(translation)
    expect(permissions.contains(translation)).toBe(false)
    expect(dictation.nextElementSibling).toBe(
      container.querySelector<HTMLElement>('[data-composer-action-state="send"]')?.parentElement
    )
    expect(container.querySelector('[data-native-chat-context-usage]')).toBeNull()

    const permissionButton = permissions.querySelector<HTMLButtonElement>('button')!
    expect(permissionButton.textContent).toBe('')
    expect(permissionButton.querySelectorAll('svg')).toHaveLength(1)
    expect(permissionButton.querySelector('svg')?.classList.contains('lucide-hand')).toBe(true)
    expect(permissionButton.getAttribute('aria-label')).toContain('Permissions')
    expect(permissionButton.getAttribute('aria-label')).toContain('Ask for approval')
    expect(permissionButton.dataset.variant).toBe('composer-permission')
    expect(permissionButton.classList.contains('size-7.5')).toBe(true)

    fireEvent.pointerDown(permissionButton, { button: 0, pointerType: 'mouse' })
    fireEvent.click(permissionButton)
    const fullAccess = await screen.findByRole('menuitemradio', { name: /Full access/ })
    fireEvent.keyDown(fullAccess, { key: 'Enter' })
    await waitFor(() => expect(setOption).toHaveBeenCalledWith('permissionMode', 'full-access'))
  })

  it('renders a 30px send button and swaps it for stop while the agent works', async () => {
    useAppStore.setState({
      settings: { ...getDefaultSettings('/fixture'), uiLanguage: 'en' }
    })
    const onSend = vi.fn()
    const onStop = vi.fn()
    const { container, rerender } = renderActions({ onSend, onStop })

    const send = container.querySelector<HTMLButtonElement>('[data-composer-action-state="send"]')!
    expect(send).not.toBeNull()
    expect(send.dataset.variant).toBe('composer-send')
    expect(send.classList.contains('size-7.5')).toBe(true)
    expect(send.classList.contains('rounded-full')).toBe(true)
    expect(send.getAttribute('aria-label')).toBe('Send')
    fireEvent.click(send)
    expect(onSend).toHaveBeenCalledTimes(1)
    expect(onStop).not.toHaveBeenCalled()

    rerender(
      <TooltipProvider>
        <NativeChatComposerActions
          attachDisabled={false}
          dictationDisabled={false}
          sendDisabled={false}
          isWorking
          isDictating={false}
          isDictationHoldMode={false}
          onAttach={noop}
          onDictationToggle={noop}
          onDictationHoldStart={noop}
          onDictationHoldEnd={noop}
          onSend={onSend}
          onStop={onStop}
          translationControl={translationControl}
          sessionOptionsSurface={surface}
          sessionOptionsSnapshot={snapshot}
          agent="codex"
        />
      </TooltipProvider>
    )

    const stop = container.querySelector<HTMLButtonElement>('[data-composer-action-state="stop"]')!
    expect(stop).not.toBeNull()
    expect(stop.dataset.variant).toBe('composer-stop')
    expect(stop.classList.contains('size-7.5')).toBe(true)
    expect(stop.getAttribute('aria-label')).toBe('Pause task')
    fireEvent.click(stop)
    expect(onStop).toHaveBeenCalledTimes(1)
  })

  it('keeps the idle send control disabled with the muted round treatment', () => {
    useAppStore.setState({
      settings: { ...getDefaultSettings('/fixture'), uiLanguage: 'en' }
    })
    const { container } = renderActions({ sendDisabled: true })
    const send = container.querySelector<HTMLButtonElement>('[data-composer-action-state="send"]')!
    expect(send.disabled).toBe(true)
    expect(send.dataset.variant).toBe('composer-send')
    expect(send.className).toContain('disabled:bg-muted')
  })
})
