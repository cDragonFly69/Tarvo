// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest'
import { render } from '@testing-library/react'
import { TooltipProvider } from '@/components/ui/tooltip'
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

const mockOpenModal = vi.fn()
const mockState = {
  openModal: mockOpenModal,
  filterRepoIds: [] as string[],
  setFilterRepoIds: vi.fn(),
  repos: [],
  sidebarBody: 'workspaces',
  groupBy: 'repo',
  setSidebarBody: vi.fn(),
  updateSettings: vi.fn(),
  settings: {},
  collapsedGroups: new Set<string>(),
  toggleCollapsedGroup: vi.fn()
}

vi.mock('@/store/index', () => ({
  useAppStore: (selector: (s: typeof mockState) => unknown) => selector(mockState)
}))

describe('SidebarNav & SidebarHeader icon placement (Design A)', () => {
  it('keeps the top search bar pure without project filter or new-session buttons', () => {
    const { container } = render(
      <TooltipProvider>
        <SidebarNav />
      </TooltipProvider>
    )
    expect(container.querySelector('[data-sidebar-top-search-bar]')).not.toBeNull()
    expect(container.querySelector('[data-sidebar-project-filter]')).toBeNull()
    expect(container.querySelector('[data-sidebar-new-session]')).toBeNull()
  })

  it('places both project filter/add and new-session buttons on the Projects section header', () => {
    const { container } = render(
      <TooltipProvider>
        <SidebarHeader onWorkspaceBoardMenuOpenChange={vi.fn()} />
      </TooltipProvider>
    )
    expect(container.querySelector('[data-sidebar-project-filter]')).not.toBeNull()
    expect(container.querySelector('[data-sidebar-new-session]')).not.toBeNull()
  })
})
