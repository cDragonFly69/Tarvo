// @vitest-environment happy-dom
import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useCodeMode } from '@/components/code-mode/code-project-session'
import SidebarNav from './SidebarNav'
import SidebarHeader from './SidebarHeader'

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({ t: (_k: string, d?: string) => d ?? _k })
}))

vi.mock('@/i18n/use-translate', () => ({
  useTranslate: () => (_k: string, d?: string) => d ?? _k
}))

vi.mock('@/lib/bot-catalog', () => ({
  useBotsEnabled: () => false,
  useBots: () => [],
  useBotHomeWorkspaces: () => []
}))

vi.mock('../../setup-guide/SetupGuideSidebarEntry', () => ({
  SetupGuideSidebarEntry: () => null
}))

vi.mock('./sidebar-header-actions', () => ({
  SidebarHeaderActions: () => <div data-testid="header-actions" />
}))

vi.mock('@/components/code-mode/code-project-session', async () => {
  const { create } = await import('zustand')
  type ModeState = { visible: boolean; openingFolder: boolean }
  const useCodeMode = create<ModeState>(() => ({ visible: false, openingFolder: false }))
  return {
    useCodeMode,
    toggleCodeMode: () => {
      useCodeMode.setState({ visible: !useCodeMode.getState().visible })
    }
  }
})

const mockOpenModal = vi.fn()
const mockState = {
  openModal: mockOpenModal,
  filterRepoIds: [],
  setFilterRepoIds: vi.fn(),
  repos: [],
  sidebarBody: 'workspaces',
  groupBy: 'repo',
  setSidebarBody: vi.fn(),
  updateSettings: vi.fn(),
  settings: { showTitlebarAppName: true },
  collapsedGroups: new Set<string>(),
  toggleCollapsedGroup: vi.fn()
}

vi.mock('@/store/index', () => ({
  useAppStore: (selector: (s: typeof mockState) => unknown) => selector(mockState)
}))

beforeEach(() => {
  mockOpenModal.mockClear()
  mockState.settings = { showTitlebarAppName: true }
  useCodeMode.setState({ visible: false, openingFolder: false })
})

afterEach(() => {
  cleanup()
})

describe('SidebarNav brand row & SidebarHeader icon placement', () => {
  it('renders a compact brand row with slider and an icon-only search trigger that opens the palette modal', () => {
    const { container } = render(
      <TooltipProvider>
        <SidebarNav />
      </TooltipProvider>
    )
    const row = container.querySelector('[data-sidebar-brand-row]')
    expect(row).not.toBeNull()
    expect(container.querySelector('[data-sidebar-top-search-bar]')).toBeNull()

    const brand = container.querySelector('[data-sidebar-brand-title]')
    expect(brand?.textContent).toBe('Tavro')
    expect(brand?.classList.contains('titlebar-app-name-brand')).toBe(true)
    expect(container.querySelector('[data-code-mode-slider]')).not.toBeNull()

    const searchTrigger = container.querySelector<HTMLButtonElement>(
      '[data-sidebar-search-trigger]'
    )
    expect(searchTrigger?.getAttribute('aria-label')).toBe('Search worktrees and browser tabs')
    expect(searchTrigger?.textContent).toBe('')
    expect(container.querySelector('input')).toBeNull()

    fireEvent.click(searchTrigger!)
    expect(mockOpenModal).toHaveBeenCalledTimes(1)
    expect(mockOpenModal).toHaveBeenCalledWith('worktree-palette')
  })

  it('switches the large brand title between Tavro and TCode with the slider', () => {
    const { container } = render(
      <TooltipProvider>
        <SidebarNav />
      </TooltipProvider>
    )
    const title = () => container.querySelector('[data-sidebar-brand-title]')?.textContent
    const code = container.querySelector<HTMLButtonElement>('[data-code-mode-option="code"]')!
    const conversation = container.querySelector<HTMLButtonElement>(
      '[data-code-mode-option="conversation"]'
    )!

    expect(title()).toBe('Tavro')
    expect(
      container.querySelector('[data-code-mode-slider]')?.getAttribute('data-code-mode-active')
    ).toBe('conversation')

    fireEvent.click(code)
    expect(title()).toBe('TCode')
    expect(
      container.querySelector('[data-code-mode-slider]')?.getAttribute('data-code-mode-active')
    ).toBe('code')
    expect(code.getAttribute('aria-label')).toBe('TCode 代码模式')
    expect(code.getAttribute('aria-pressed')).toBe('true')

    fireEvent.click(conversation)
    expect(title()).toBe('Tavro')
  })

  it('hides the brand title from settings while keeping the mode slider', () => {
    mockState.settings = { showTitlebarAppName: false }
    const { container } = render(
      <TooltipProvider>
        <SidebarNav />
      </TooltipProvider>
    )
    expect(container.querySelector('[data-sidebar-brand-title]')).toBeNull()
    expect(container.querySelector('[data-code-mode-slider]')).not.toBeNull()
  })

  it('keeps the Projects header filter/add controls in place', () => {
    const { container } = render(
      <TooltipProvider>
        <SidebarHeader onWorkspaceBoardMenuOpenChange={vi.fn()} />
      </TooltipProvider>
    )
    expect(container.querySelector('[data-sidebar-project-filter]')).not.toBeNull()
    expect(container.querySelector('[data-sidebar-new-session]')).not.toBeNull()
  })
})
