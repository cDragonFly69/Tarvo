// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Bot } from '../../../../../shared/bot-types'
import { BotLookAroundSection } from './BotLookAroundSection'

vi.mock('@/components/bots/use-bot-activity', () => ({
  useBotActivity: () => ({ upNext: undefined })
}))

afterEach(() => {
  cleanup()
})

function makeBot(lookAround?: Bot['lookAround']): Bot {
  return {
    id: 'bot-1',
    name: 'Review bot',
    agent: 'claude',
    paused: false,
    lookAround
  } as unknown as Bot
}

describe('BotLookAroundSection', () => {
  it('defaults the switch off and explains the background quota cost', () => {
    render(<BotLookAroundSection bot={makeBot()} update={vi.fn(async () => null)} />)
    expect(screen.getByRole('switch', { name: 'Look around' }).getAttribute('aria-checked')).toBe(
      'false'
    )
    expect(
      screen.getByText(
        'Off by default. When turned on, it runs in the background on schedule and uses your Claude Code plan quota.'
      )
    ).toBeTruthy()
  })

  it('keeps the hint visible and the switch on when explicitly enabled', () => {
    render(
      <BotLookAroundSection
        bot={makeBot({
          on: true,
          every: 'every-4h',
          weekdaysOnly: true,
          focus: '',
          since: 1
        })}
        update={vi.fn(async () => null)}
      />
    )
    expect(screen.getByRole('switch', { name: 'Look around' }).getAttribute('aria-checked')).toBe(
      'true'
    )
    expect(
      screen.getByText(
        'Off by default. When turned on, it runs in the background on schedule and uses your Claude Code plan quota.'
      )
    ).toBeTruthy()
  })
})
