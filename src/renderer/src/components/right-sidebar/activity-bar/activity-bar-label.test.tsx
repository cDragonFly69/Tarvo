// @vitest-environment happy-dom
import { DndContext } from '@dnd-kit/core'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { ActivityBarButton, type ActivityBarItem } from './activity-bar-buttons'
import { getTopActivityBarLayout } from './activity-bar-overflow'
import { getDefaultRightSidebarActivityItems } from './right-sidebar-default-activity-items'
import { RightSidebarTopActivityBar } from './right-sidebar-top-activity-bar'

vi.mock('@/i18n/use-translate', () => ({
  useTranslate: () => (_key: string, fallback?: string) => fallback ?? _key
}))

afterEach(cleanup)

const TestIcon = ({
  size,
  className
}: {
  size?: number
  className?: string
}): React.JSX.Element => (
  <svg data-testid="tab-icon" width={size} height={size} className={className} />
)

function item(id: ActivityBarItem['id'], title: string): ActivityBarItem {
  return { id, title, icon: TestIcon, shortcut: '' }
}

it('opens the title only on the active top-bar tab and keeps every other tab icon-only without bottom underline', () => {
  const items = [
    item('explorer', 'Explorer'),
    item('vault', 'Agents'),
    item('source-control', 'Source Control'),
    item('network', '网络')
  ]
  for (const activeItem of items) {
    cleanup()
    const { container } = render(
      <TooltipProvider>
        {items.map((entry) => (
          <ActivityBarButton
            key={entry.id}
            item={entry}
            active={entry.id === activeItem.id}
            layout="top"
            onClick={vi.fn()}
          />
        ))}
      </TooltipProvider>
    )
    const buttons = screen.getAllByRole('button')
    expect(buttons.map((b) => b.textContent)).toEqual(
      items.map((entry) => (entry.id === activeItem.id ? entry.title : ''))
    )
    const activeButton = buttons[items.indexOf(activeItem)]
    expect(activeButton.getAttribute('aria-current')).toBe('page')
    expect(activeButton.className).toContain('bg-foreground/10')
    expect(container.querySelector('.bg-activity-bar-indicator')).toBeNull()

    const icons = screen.getAllByTestId('tab-icon')
    expect(icons).toHaveLength(items.length)
    for (const icon of icons) {
      expect(icon.getAttribute('width')).toBe('16')
      expect(icon.getAttribute('height')).toBe('16')
      expect(icon.getAttribute('class')).toContain('size-4')
    }
  }
})

it('keeps only the active tab labeled with uniform icon sizes and no bottom underline across all 5 bot tabs', () => {
  const t = ((_key: string, fallback?: string) => fallback ?? _key) as Parameters<
    typeof getDefaultRightSidebarActivityItems
  >[0]['t']
  const allDefaults = getDefaultRightSidebarActivityItems({
    t,
    explorerShortcut: '',
    sourceControlShortcut: '',
    checksShortcut: '',
    portsShortcut: '',
    isBot: true,
    showsHomeTab: true
  })
  const botTabIds = ['bot-activity', 'bot-connectors', 'bot-chats', 'explorer', 'network'] as const
  const botItems = botTabIds.map((id) => {
    const found = allDefaults.find((entry) => entry.id === id)
    if (!found) {
      throw new Error(`Missing bot tab item: ${id}`)
    }
    return found
  })

  for (const stripWidth of [420, 280]) {
    for (const activeTab of botTabIds) {
      cleanup()
      const layout = getTopActivityBarLayout(botItems, stripWidth, activeTab, 8)
      const { container } = render(
        <DndContext>
          <RightSidebarTopActivityBar
            hasDesktopWindowChrome={false}
            topActivityStripRef={vi.fn()}
            topActivityLayout={layout}
            effectiveTab={activeTab}
            onSelectTab={vi.fn()}
            checksStatus={null}
            closeButton={null}
            activityBarPosition="top"
            onChangeActivityBarPosition={vi.fn()}
            arrangementItems={botItems}
            isBotPage
          />
        </DndContext>
      )

      const buttons = botTabIds.map((id) =>
        container.querySelector<HTMLButtonElement>(`button[data-activity-item-id="${id}"]`)
      )
      expect(buttons.every(Boolean)).toBe(true)

      for (let i = 0; i < botItems.length; i += 1) {
        const btn = buttons[i]!
        const expected = botItems[i]
        const isActive = expected.id === activeTab
        expect(btn.textContent).toBe(isActive ? expected.title : '')
        if (isActive) {
          expect(btn.getAttribute('aria-current')).toBe('page')
          expect(btn.className).toContain('bg-foreground/10')
        } else {
          expect(btn.getAttribute('aria-current')).toBeNull()
          expect(btn.className).toContain('w-8')
          expect(btn.className).not.toContain('opacity-60')
        }
        const svg = btn.querySelector('svg')
        expect(svg).not.toBeNull()
        expect(svg?.getAttribute('width')).toBe('16')
        expect(svg?.getAttribute('height')).toBe('16')
        expect(svg?.getAttribute('class')).toContain('size-4')
      }

      // Specifically guarantee zero bottom underline indicator on Network and every other top tab.
      expect(container.querySelector('.bg-activity-bar-indicator')).toBeNull()
    }
  }
})
