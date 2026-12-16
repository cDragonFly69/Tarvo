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
  it('shows model, effort and chevron on one compact line while keeping detail for machines', () => {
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
    expect(body.className).toContain('flex')
    expect(body.className).not.toContain('flex-col')
    expect(trigger.querySelector('[data-model-trigger-name]')?.textContent).toBe('GPT-6')
    expect(trigger.querySelector('[data-model-trigger-effort]')?.textContent).toBe('High')
    expect(trigger.querySelector('[data-model-trigger-chevron]')).not.toBeNull()
    const detail = trigger.querySelector<HTMLElement>('[data-model-trigger-detail]')!
    expect(detail.className).toContain('sr-only')
    expect(detail.textContent).toBe('OpenAI · High')
  })
})
