// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { ActivityBarButton, type ActivityBarItem } from './activity-bar-buttons'

vi.mock('@/i18n/use-translate', () => ({
  useTranslate: () => (_key: string, fallback?: string) => fallback ?? _key
}))

afterEach(cleanup)

const GlobeIcon = (): React.JSX.Element => <svg data-testid="globe-icon" />

function item(id: ActivityBarItem['id'], title: string): ActivityBarItem {
  return { id, title, icon: GlobeIcon, shortcut: '' }
}

it('opens the title only on the active top-bar tab and keeps every other tab icon-only', async () => {
  const items = [item('explorer', 'Explorer'), item('vault', 'Agents'), item('network', '网络')]
  const { rerender } = render(
    <TooltipProvider>
      <ActivityBarButton item={items[0]} active={false} layout="top" onClick={vi.fn()} />
      <ActivityBarButton item={items[1]} active={false} layout="top" onClick={vi.fn()} />
      <ActivityBarButton item={items[2]} active layout="top" onClick={vi.fn()} />
    </TooltipProvider>
  )
  const buttons = screen.getAllByRole('button')
  expect(buttons.map((b) => b.textContent)).toEqual(['', '', '网络'])
  expect(buttons[2].getAttribute('aria-current')).toBe('page')
  expect(screen.getAllByTestId('globe-icon')).toHaveLength(3)

  rerender(
    <TooltipProvider>
      <ActivityBarButton item={items[0]} active layout="top" onClick={vi.fn()} />
      <ActivityBarButton item={items[1]} active={false} layout="top" onClick={vi.fn()} />
      <ActivityBarButton item={items[2]} active={false} layout="top" onClick={vi.fn()} />
    </TooltipProvider>
  )
  expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Explorer', '', ''])
})

it('keeps the active title on a page where every tab is pill-shaped (bot page)', () => {
  const items = [
    { ...item('bot-activity', 'Home'), botOnly: true, labeledTab: true },
    { ...item('network', '网络'), onBotPage: true }
  ]
  render(
    <TooltipProvider>
      <ActivityBarButton
        item={items[0]}
        active={false}
        layout="top"
        compact={false}
        onClick={vi.fn()}
      />
      <ActivityBarButton item={items[1]} active layout="top" compact={false} onClick={vi.fn()} />
    </TooltipProvider>
  )
  expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Home', '网络'])
})
