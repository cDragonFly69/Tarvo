// @vitest-environment happy-dom
import { DndContext } from '@dnd-kit/core'
import { cleanup, render } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { getTopActivityBarLayout } from './activity-bar-overflow'
import { getDefaultRightSidebarActivityItems } from './right-sidebar-default-activity-items'
import { RightSidebarTopActivityBar } from './right-sidebar-top-activity-bar'

vi.mock('@/i18n/use-translate', () => ({
  useTranslate: () => (_key: string, fallback?: string) => fallback ?? _key
}))

afterEach(cleanup)

it('preserves all five bot tabs, labels and accessible names as the strip narrows', () => {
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

  for (const stripWidth of [420, 260]) {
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
        if (stripWidth === 420 || isActive) {
          expect(btn.textContent).toBe(expected.title)
        }
        expect(btn.getAttribute('aria-label')).toBe(expected.title)
        expect(btn.getAttribute('aria-current')).toBe(isActive ? 'page' : null)
        expect(btn.querySelector('svg')?.getAttribute('width')).toBe('14')
      }

      if (stripWidth === 260) {
        expect(buttons.some((button) => !button?.textContent)).toBe(true)
      }
    }
  }
})
