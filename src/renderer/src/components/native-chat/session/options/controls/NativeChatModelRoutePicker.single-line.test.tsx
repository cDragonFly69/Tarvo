// @vitest-environment happy-dom

import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { CcSwitchProvider } from '../../../../../../../shared/cc-switch/cc-switch-types'
import { NativeChatModelRoutePicker } from './NativeChatModelRoutePicker'

const catalog = {
  models: [],
  error: null,
  nextCheckAt: 0,
  loading: false,
  reload: () => {},
  refresh: () => {}
}

const provider: CcSwitchProvider = {
  id: `ccs-${'d'.repeat(64)}`,
  name: 'Fixture API',
  current: true,
  authentication: 'api',
  models: [
    { id: 'gpt-5.6-sol', label: 'gpt-5.6-sol', reasoningLevels: [] },
    { id: 'gpt-5.6-terra', label: 'GPT-5.6 Terra', reasoningLevels: [] },
    { id: 'gpt-5.6-luna', label: 'GPT-5.6 Luna', reasoningLevels: [] }
  ]
}

afterEach(() => {
  cleanup()
})

function renderPicker(surface: 'models' | 'combined'): ReturnType<typeof render> {
  return render(
    <TooltipProvider>
      <NativeChatModelRoutePicker
        surface={surface}
        app="codex"
        choices={[]}
        catalog={catalog}
        currentValue="gpt-5.6-sol"
        currentProvider={provider.id}
        providers={[provider]}
        canUseNative
        canChangeRoute
        readOnlyReason={null}
        busy={false}
        onSelect={vi.fn(async () => {})}
      />
    </TooltipProvider>
  )
}

function modelOptions(container: HTMLElement): HTMLElement[] {
  return [...container.querySelectorAll<HTMLElement>('[role="option"]')]
}

function optionFor(container: HTMLElement, label: string): HTMLElement | undefined {
  return modelOptions(container).find(
    (option) => option.querySelector<HTMLElement>('[title]')?.textContent === label
  )
}

describe.each(['models', 'combined'] as const)(
  'NativeChatModelRoutePicker single-line rows (%s)',
  (surface) => {
    it('renders only the display name and keeps the raw model ID in the title', () => {
      const { container } = renderPicker(surface)
      expect(container.querySelector('[data-model-id]')).toBeNull()
      const terra = optionFor(container, 'GPT-5.6 Terra')
      const sol = optionFor(container, 'gpt-5.6-sol')
      expect(terra).toBeDefined()
      expect(sol).toBeDefined()
      expect(terra!.textContent).not.toContain('gpt-5.6-terra')
      expect(terra!.querySelector<HTMLElement>('[title]')?.getAttribute('title')).toBe(
        'gpt-5.6-terra'
      )
      expect(sol!.querySelector<HTMLElement>('[title]')?.getAttribute('title')).toBe('gpt-5.6-sol')
      for (const option of modelOptions(container)) {
        const label = option.querySelector<HTMLElement>('[title]')
        expect(label?.className).toContain('min-w-0')
        expect(label?.className).toContain('flex-1')
        expect(label?.className).toContain('truncate')
        expect(label?.className).not.toContain('whitespace-normal')
      }
    })

    it('still finds a model by its raw model ID', async () => {
      const { container } = renderPicker(surface)
      const input = container.querySelector<HTMLInputElement>('[data-model-picker-search] input')
      expect(input).not.toBeNull()
      fireEvent.change(input!, { target: { value: 'gpt-5.6-terra' } })
      await waitFor(() => {
        const visible = modelOptions(container).filter((option) => !option.hidden)
        expect(visible).toHaveLength(1)
        expect(visible[0]!.querySelector<HTMLElement>('[title]')?.textContent).toBe('GPT-5.6 Terra')
      })
    })
  }
)
