// @vitest-environment happy-dom
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { SidebarBotsNavEntry } from './SidebarBotsNavEntry'

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({ t: (_k: string, d?: string) => d ?? _k })
}))

vi.mock('@/i18n/use-translate', () => ({
  useTranslate: () => (_k: string, d?: string) => d ?? _k
}))

type MockBot = {
  id: string
  name: string
  hostId: string
  folderWorkspaceId: string
  paused: boolean
  agent?: string
}
type MockHome = {
  id: string
  path: string
  name: string
  hostId: string
  isUnread: boolean
}

const mockState = vi.hoisted(() => ({
  bots: [] as MockBot[],
  homes: [] as MockHome[],
  activeView: 'terminal' as string,
  activeWorkspaceKey: null as string | null,
  openBotsPage: vi.fn(),
  setActiveView: vi.fn(),
  openBotHomeTab: vi.fn().mockResolvedValue(true),
  revealBotHome: vi.fn(),
  toastError: vi.fn()
}))

const mockFact = {
  own: 'working' as const,
  status: 'working' as const,
  unread: false,
  paused: false,
  attention: false,
  activeWorkerCount: 3
}

vi.mock('@/lib/bot-catalog', () => ({
  useBots: () => mockState.bots,
  useBotHomeWorkspaces: () => mockState.homes,
  openBotHomeTab: (...args: unknown[]) => mockState.openBotHomeTab(...args)
}))

vi.mock('@/store', () => ({
  useAppStore: Object.assign(
    (selector: (s: Record<string, unknown>) => unknown) =>
      selector({
        activeView: mockState.activeView,
        activeWorkspaceKey: mockState.activeWorkspaceKey,
        activeWorktreeId: null,
        openBotsPage: mockState.openBotsPage,
        setActiveView: mockState.setActiveView
      }),
    {
      getState: () => ({
        activeView: mockState.activeView,
        setActiveView: mockState.setActiveView
      })
    }
  )
}))

vi.mock('@/lib/bot-group-catalog', () => ({
  selectActiveBotGroupRoomId: () => null
}))

vi.mock('./BotCollapsedPreview', () => ({
  useBotPreviewFacts: (rows: { bot: MockBot; home: MockHome }[]) =>
    rows.map((row) => ({ ...mockFact, ...row }))
}))

vi.mock('./BotHoverNeedsYou', () => ({
  revealBotHome: () => mockState.revealBotHome()
}))
vi.mock('sonner', () => ({
  toast: { error: (...args: unknown[]) => mockState.toastError(...args) }
}))
vi.mock('./lazy-bot-dialogs', () => ({ LazyNewBotDialog: () => null }))
vi.mock('./BotAvatar', () => ({ BotAvatar: () => <span data-testid="bot-avatar" /> }))

function seedBots(bots: MockBot[]): void {
  mockState.bots = bots
  mockState.homes = bots.map((bot) => ({
    id: bot.folderWorkspaceId,
    path: `/tmp/${bot.folderWorkspaceId}`,
    name: bot.name,
    hostId: bot.hostId,
    isUnread: false
  }))
}

function botFixture(overrides: Partial<MockBot> & Pick<MockBot, 'id' | 'name'>): MockBot {
  return {
    hostId: 'local',
    folderWorkspaceId: `fw-${overrides.id}`,
    paused: false,
    agent: 'codex',
    ...overrides
  }
}

function renderSection(): HTMLElement {
  return render(
    <TooltipProvider>
      <SidebarBotsNavEntry />
    </TooltipProvider>
  ).container
}

describe('SidebarBotsNavEntry', () => {
  beforeEach(() => {
    mockState.activeView = 'terminal'
    mockState.activeWorkspaceKey = null
    mockState.openBotsPage.mockClear()
    mockState.setActiveView.mockClear()
    mockState.openBotHomeTab.mockReset().mockResolvedValue(true)
    mockState.revealBotHome.mockClear()
    mockState.toastError.mockClear()
    seedBots([botFixture({ id: 'bot-1', name: 'Release Bot', agent: 'codex' })])
  })

  afterEach(() => {
    cleanup()
  })

  it('renders the bot name and activity cluster without provider brand icons', () => {
    const container = renderSection()
    const row = container.querySelector<HTMLButtonElement>('[data-sidebar-bot-row="bot-1"]')!
    const name = row.querySelector<HTMLElement>('[data-sidebar-bot-name]')
    expect(name?.className).toContain('min-w-0')
    expect(name?.className).toContain('truncate')
    expect(name?.textContent).toBe('Release Bot')
    expect(row.querySelector('[data-sidebar-bot-provider-icon]')).toBeNull()

    const activity = row.querySelector<HTMLElement>('[data-bot-activity-cluster]')!
    expect(activity).not.toBeNull()
    expect(name!.compareDocumentPosition(activity) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(row.querySelector('[data-bot-worker-count]')?.textContent).toBe('3')
    expect(row.querySelector('[data-bot-activity-spinner]')).not.toBeNull()
  })

  it('caps inline bots to 4 while keeping the active bot visible and opens the Bots directory', () => {
    seedBots([
      botFixture({ id: 'bot-1', name: 'Bot 1' }),
      botFixture({ id: 'bot-2', name: 'Bot 2' }),
      botFixture({ id: 'bot-3', name: 'Bot 3' }),
      botFixture({ id: 'bot-4', name: 'Bot 4' }),
      botFixture({ id: 'bot-5', name: 'Bot 5' })
    ])
    mockState.activeWorkspaceKey = 'folder:fw-bot-5'
    const container = renderSection()
    const rows = Array.from(container.querySelectorAll('[data-sidebar-bot-row]'), (el) =>
      el.getAttribute('data-sidebar-bot-row')
    )
    expect(rows).toEqual(['bot-1', 'bot-2', 'bot-3', 'bot-5'])

    const moreEntry = container.querySelector<HTMLButtonElement>('[data-sidebar-bots-more-entry]')!
    expect(moreEntry).not.toBeNull()
    expect(moreEntry.querySelector('[data-sidebar-bots-more-count]')?.textContent).toBe('5')
    fireEvent.click(moreEntry)
    expect(mockState.openBotsPage).toHaveBeenCalledTimes(1)
  })

  it('highlights the All bots entry when activeView is bots', () => {
    mockState.activeView = 'bots'
    const container = renderSection()
    const moreEntry = container.querySelector<HTMLButtonElement>('[data-sidebar-bots-more-entry]')!
    expect(moreEntry.getAttribute('aria-current')).toBe('page')
  })

  it('reveals bot home only when openBotHomeTab succeeds and reports errors via toast', async () => {
    const container = renderSection()
    const row = container.querySelector<HTMLButtonElement>('[data-sidebar-bot-row="bot-1"]')!

    fireEvent.click(row)
    await waitFor(() => expect(mockState.revealBotHome).toHaveBeenCalledTimes(1))

    mockState.revealBotHome.mockClear()
    mockState.openBotHomeTab.mockRejectedValueOnce(new Error('offline'))
    fireEvent.click(row)
    await waitFor(() => expect(mockState.toastError).toHaveBeenCalledTimes(1))
    expect(mockState.revealBotHome).not.toHaveBeenCalled()
  })
})
