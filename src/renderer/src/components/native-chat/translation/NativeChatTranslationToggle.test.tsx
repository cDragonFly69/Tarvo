// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_LOCAL_TRANSLATION_SETTINGS,
  EMPTY_LOCAL_TRANSLATION_STATUS,
  type TranslationState
} from '../../../../../shared/tavro-tools/chat-translation-contract'
import { TooltipProvider } from '@/components/ui/tooltip'
import { NativeChatTranslationToggle } from './NativeChatTranslationToggle'
import { observeNativeChatTranslationState } from './native-chat-translation-state'

const baseState: TranslationState = {
  outgoing: false,
  incoming: false,
  mode: 'local',
  local: DEFAULT_LOCAL_TRANSLATION_SETTINGS,
  localStatus: EMPTY_LOCAL_TRANSLATION_STATUS,
  profiles: [],
  source: null,
  revision: 1
}

let state: TranslationState = baseState
const setFlag = vi.fn(async (direction: 'outgoing' | 'incoming', enabled: boolean) => {
  state = {
    ...state,
    [direction]: enabled,
    revision: state.revision + 1
  }
  observeNativeChatTranslationState(state)
  return state
})

beforeEach(() => {
  state = baseState
  setFlag.mockClear()
  observeNativeChatTranslationState(state)
  Object.assign(window, {
    api: {
      ...(window as unknown as { api?: Record<string, unknown> }).api,
      nativeChatTranslation: {
        state: async () => state,
        setFlag,
        onChanged: () => () => {}
      }
    }
  })
})

afterEach(() => {
  cleanup()
})

function renderToggle() {
  return render(
    <TooltipProvider>
      <NativeChatTranslationToggle sessionId="session-1" scope="scope-1" />
    </TooltipProvider>
  )
}

describe('NativeChatTranslationToggle', () => {
  it('stays a fixed 30px pure icon that shifts from light gray to full foreground when on', async () => {
    renderToggle()
    const toggle = await screen.findByRole('button', { name: 'Translation off' })
    expect(toggle.getAttribute('aria-pressed')).toBe('false')
    expect(toggle.hasAttribute('data-active')).toBe(false)
    expect(toggle.textContent).toBe('')
    expect(toggle.dataset.variant).toBe('composer-translation')
    expect(toggle.classList.contains('size-7.5')).toBe(true)
    expect(toggle.classList.contains('text-muted-foreground/60')).toBe(true)
    expect(toggle.className).not.toContain('data-[active=true]:w-auto')
    expect(toggle.className).not.toContain('bg-chat-translation-surface')
    expect(toggle.querySelector('svg')?.getAttribute('stroke-width')).toBe('1.65')

    fireEvent.click(toggle)
    await waitFor(() => expect(setFlag).toHaveBeenCalledWith('outgoing', true))
    await waitFor(() => expect(toggle.getAttribute('aria-label')).toBe('Translation on'))
    expect(toggle.getAttribute('aria-pressed')).toBe('true')
    expect(toggle.getAttribute('data-active')).toBe('true')
    expect(toggle.textContent).toBe('')
    expect(toggle.className).toContain('data-[active=true]:text-foreground')
    expect(toggle.className).not.toContain('rounded-full')
    expect(toggle.querySelector('svg')?.getAttribute('stroke-width')).toBe('1.95')

    fireEvent.click(toggle)
    await waitFor(() => expect(setFlag).toHaveBeenLastCalledWith('outgoing', false))
    await waitFor(() => expect(toggle.getAttribute('aria-label')).toBe('Translation off'))
    expect(toggle.getAttribute('aria-pressed')).toBe('false')
    expect(toggle.hasAttribute('data-active')).toBe(false)
    expect(toggle.textContent).toBe('')
  })

  it('names the off state in the tooltip and includes the direction when on', async () => {
    renderToggle()
    const toggle = await screen.findByRole('button', { name: 'Translation off' })
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }))
    toggle.focus()
    let tooltip = await screen.findByRole('tooltip')
    expect(tooltip.textContent).toContain('Translation off')

    fireEvent.click(toggle)
    await waitFor(() => expect(toggle.getAttribute('aria-label')).toBe('Translation on'))
    toggle.blur()
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }))
    toggle.focus()
    tooltip = await screen.findByRole('tooltip')
    expect(tooltip.textContent).toContain('Translation on')
    expect(tooltip.textContent).toContain('ZH → EN')
  })
})
