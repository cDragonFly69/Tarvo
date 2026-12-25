// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { Popover } from '@/components/ui/popover'
import { TooltipProvider } from '@/components/ui/tooltip'
import { NativeChatPickerTrigger } from './NativeChatPickerTrigger'

afterEach(() => {
  cleanup()
})

describe('NativeChatPickerTrigger', () => {
  it('shows icon, model, effort, fast badge and chevron on one compact line while keeping provider in tooltip and accessible name', () => {
    render(
      <TooltipProvider delayDuration={0}>
        <Popover open={false}>
          <NativeChatPickerTrigger
            icon={<span data-testid="model-icon" />}
            label="GPT-6"
            model={{
              picked: true,
              detail: 'OpenAI · High',
              sourceLabel: 'OpenAI',
              effortLabel: 'High',
              fast: true,
              meter: {
                choices: [{ value: 'low' }, { value: 'high' }],
                currentValue: 'high'
              }
            }}
            accessibleName="Model GPT-6 OpenAI · High"
            tooltipLabel="Model GPT-6 OpenAI · High"
            disabled={false}
            disabledReason={null}
            dispatched={false}
            triggerRef={null}
            onOpen={() => {}}
          />
        </Popover>
      </TooltipProvider>
    )

    const trigger = screen.getByRole('button', { name: 'Model GPT-6 OpenAI · High' })
    expect(trigger.dataset.variant).toBe('model-picker')
    expect(trigger.querySelector('[data-testid="model-icon"]')).not.toBeNull()
    const body = trigger.querySelector<HTMLElement>('[data-model-trigger-body]')!
    expect(body.className).toContain('flex')
    expect(body.className).not.toContain('flex-col')
    expect(body.className).toContain('min-w-0')
    expect(body.className).toContain('max-w-full')
    const name = trigger.querySelector<HTMLElement>('[data-model-trigger-name]')!
    expect(name.className).toContain('min-w-0')
    expect(name.className).toContain('max-w-full')
    const effort = trigger.querySelector<HTMLElement>('[data-model-trigger-effort]')!
    expect(name.textContent).toBe('GPT-6')
    expect(effort.textContent).toBe('High')
    expect(name.parentElement).toBe(body)
    expect(effort.parentElement).toBe(body)
    expect(trigger.querySelector('[data-model-trigger-fast="on"]')).not.toBeNull()
    expect(trigger.querySelector('[data-model-trigger-chevron]')).not.toBeNull()
    expect(trigger.querySelector('[data-model-trigger-provider]')).toBeNull()
    expect(trigger.querySelector('[data-model-trigger-source]')).toBeNull()
    const detail = trigger.querySelector<HTMLElement>('[data-model-trigger-detail]')!
    expect(detail.className).toContain('sr-only')
    expect(detail.textContent).toBe('OpenAI · High')

    fireEvent.focus(trigger)
    expect(screen.getByRole('tooltip').textContent).toContain('Model GPT-6 OpenAI · High')
  })
})
