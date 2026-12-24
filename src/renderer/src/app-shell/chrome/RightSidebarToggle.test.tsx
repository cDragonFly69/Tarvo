// @vitest-environment happy-dom

import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'

vi.mock('../../store', () => ({
  useAppStore: (selector: (state: Record<string, unknown>) => unknown) =>
    selector({
      toggleRightSidebar: vi.fn(),
      rightSidebarOpen: false,
      activeWorktreeId: null
    })
}))

vi.mock('../../lib/keyboard/useShortcutLabel', () => ({
  useShortcutLabel: () => '⌘\\'
}))

vi.mock('../../components/bots/bot-workspace', () => ({
  useBotForWorkspace: () => null
}))

vi.mock('../../components/bots/use-bot-now', () => ({
  useBotNeedsYouCount: () => 0,
  useBotNow: () => 0
}))

import { RightSidebarToggle } from './RightSidebarToggle'

afterEach(() => {
  cleanup()
})

describe('RightSidebarToggle', () => {
  it('accepts clicks inside a pointer-events-none titlebar slot', () => {
    const { container } = render(
      <TooltipProvider>
        <div className="pointer-events-none">
          <RightSidebarToggle />
        </div>
      </TooltipProvider>
    )
    const button = screen.getByRole('button', { name: 'Toggle right sidebar' })
    expect(button.className).toContain('pointer-events-auto')
    expect(container.querySelector('.pointer-events-none .pointer-events-auto')).toBe(button)
  })
})
