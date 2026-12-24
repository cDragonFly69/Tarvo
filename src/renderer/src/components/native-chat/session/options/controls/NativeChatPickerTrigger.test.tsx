// @vitest-environment happy-dom

import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { Popover } from '@/components/ui/popover'
import { TooltipProvider } from '@/components/ui/tooltip'
import { NativeChatPickerTrigger } from './NativeChatPickerTrigger'

afterEach(() => {
  cleanup()
})

describe('NativeChatPickerTrigger', () => {
  it('shows the model and effort on one line and the provider underneath', () => {
    render(
      <TooltipProvider>
        <Popover open={false}>
          <NativeChatPickerTrigger
            icon={<span data-testid="model-icon" />}
            label="GPT-6"
            model={{
              picked: true,
              detail: 'OpenAI · High',
              sourceLabel: 'OpenAI',
              effortLabel: 'High',
              meter: {
                choices: [{ value: 'low' }, { value: 'high' }],
                currentValue: 'high'
              }
            }}
            accessibleName="Model GPT-6 High"
            tooltipLabel="Model GPT-6 High"
            disabled={false}
            disabledReason={null}
            dispatched={false}
            triggerRef={null}
            onOpen={() => {}}
          />
        </Popover>
      </TooltipProvider>
    )

    const trigger = screen.getByRole('button', { name: 'Model GPT-6 High' })
    expect(trigger.dataset.variant).toBe('model-picker')
    const body = trigger.querySelector<HTMLElement>('[data-model-trigger-body]')!
    expect(body.className).toContain('flex-col')
    const name = trigger.querySelector<HTMLElement>('[data-model-trigger-name]')!
    const nameRow = name.parentElement!
    expect(nameRow.className).toContain('min-w-0')
    expect(nameRow.className).toContain('max-w-full')
    expect(name.className).toContain('min-w-0')
    expect(name.className).toContain('max-w-full')
    const effort = trigger.querySelector<HTMLElement>('[data-model-trigger-effort]')!
    expect(name.textContent).toBe('GPT-6')
    expect(effort.textContent).toBe('High')
    expect(name.parentElement).toBe(effort.parentElement)
    expect(name.parentElement).not.toBe(body)
    expect(trigger.querySelector('[data-model-trigger-chevron]')).not.toBeNull()
    const provider = trigger.querySelector<HTMLElement>('[data-model-trigger-provider]')!
    expect(provider.textContent).toBe('OpenAI')
    expect(provider.className).not.toContain('sr-only')
    const detail = trigger.querySelector<HTMLElement>('[data-model-trigger-detail]')!
    expect(detail.className).toContain('sr-only')
    expect(detail.textContent).toBe('OpenAI · High')
  })
})
