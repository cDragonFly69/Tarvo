// @vitest-environment happy-dom

import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import SidebarNav from './SidebarNav'

const mockState = vi.hoisted(() => ({
  openModal: vi.fn(),
  filterRepoIds: [] as string[]
}))

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({ t: (_k: string, d?: string) => d ?? _k })
}))

vi.mock('@/i18n/use-translate', () => ({
  useTranslate: () => (_k: string, d?: string) => d ?? _k
}))

vi.mock('@/lib/bot-catalog', () => ({
  useBotsEnabled: () => false
}))

vi.mock('@/lib/keyboard/useShortcutLabel', () => ({
  useShortcutLabel: () => '⌘K'
}))

vi.mock('@/app-shell/chrome/SidebarModeBrand', () => ({
  SidebarModeBrand: () => <div data-testid="mode-brand">Tavro</div>
}))

vi.mock('../../setup-guide/SetupGuideSidebarEntry', () => ({
  SetupGuideSidebarEntry: () => null
}))

vi.mock('@/store/index', () => ({
  useAppStore: (selector: (s: typeof mockState) => unknown) => selector(mockState)
}))

afterEach(() => {
  cleanup()
  mockState.openModal.mockClear()
  mockState.filterRepoIds = []
})

describe('SidebarNav minimal action block', () => {
  it('renders borderless New chat and Search rows with shortcut hint below SidebarModeBrand', () => {
    const { container } = render(
      <TooltipProvider>
        <SidebarNav />
      </TooltipProvider>
    )

    const brand = container.querySelector('[data-sidebar-brand-row]')!
    const newChat = container.querySelector<HTMLButtonElement>('[data-sidebar-new-session]')!
    const search = container.querySelector<HTMLButtonElement>('[data-sidebar-search-trigger]')!

    expect(brand.compareDocumentPosition(newChat) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(newChat.compareDocumentPosition(search) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(newChat.textContent).toContain('New chat')
    expect(search.textContent).toContain('Search')
    expect(search.querySelector('[data-sidebar-search-shortcut]')?.textContent).toBe('⌘K')
    expect(newChat.className).not.toContain('border')
    expect(search.className).not.toContain('border')

    fireEvent.click(newChat)
    expect(mockState.openModal).toHaveBeenCalledWith('new-workspace-composer', undefined)

    fireEvent.click(search)
    expect(mockState.openModal).toHaveBeenCalledWith('worktree-palette')
  })
})
