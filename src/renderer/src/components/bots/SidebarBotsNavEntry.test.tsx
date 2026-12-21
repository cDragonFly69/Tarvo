// @vitest-environment happy-dom
import { cleanup, render } from '@testing-library/react'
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
  homes: [] as MockHome[]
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
  openBotHomeTab: vi.fn().mockResolvedValue(undefined)
}))

vi.mock('@/store', () => ({
  useAppStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector({ activeView: 'terminal', activeWorkspaceKey: null, activeWorktreeId: null })
}))

vi.mock('@/lib/bot-group-catalog', () => ({
  selectActiveBotGroupRoomId: () => null
}))

vi.mock('./BotCollapsedPreview', () => ({
  useBotPreviewFacts: (rows: { bot: MockBot; home: MockHome }[]) =>
    rows.map((row) => ({ ...mockFact, ...row }))
}))

vi.mock('./BotRow', () => ({ openBotHomePanelFromSidebar: vi.fn() }))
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
    seedBots([botFixture({ id: 'bot-1', name: 'Release Bot', agent: 'codex' })])
  })

  afterEach(() => {
    cleanup()
  })

  it('renders the worker count beside the working spinner without breaking the name layout', () => {
    const container = renderSection()
    const row = container.querySelector<HTMLButtonElement>('[data-sidebar-bot-row="bot-1"]')!
    const name = row.querySelector<HTMLElement>('[data-sidebar-bot-name]')
    expect(name?.className).toContain('min-w-0')
    expect(name?.className).toContain('truncate')
    expect(name?.textContent).toBe('Release Bot')

    const icon = row.querySelector<HTMLElement>('[data-sidebar-bot-provider-icon="codex"]')
    expect(icon).not.toBeNull()
    const nameWrap = name?.parentElement
    expect(nameWrap?.className).toContain('min-w-0')
    expect(nameWrap?.className).toContain('flex-1')
    expect(nameWrap?.getAttribute('class')).toContain('gap-1.5')
    expect(nameWrap?.contains(icon!)).toBe(true)

    const activity = row.querySelector<HTMLElement>('[data-bot-activity-cluster]')!
    expect(activity).not.toBeNull()
    expect(icon!.compareDocumentPosition(activity) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(row.querySelector('[data-bot-worker-count]')?.textContent).toBe('3')
    expect(row.querySelector('[data-bot-activity-spinner]')).not.toBeNull()
  })

  it.each([
    ['codex', 'Codex', 'svg'],
    ['claude', 'Claude', 'svg'],
    ['antigravity', 'Antigravity', 'img'],
    ['cursor', 'Cursor', 'img'],
    ['dsh', 'DeepSeek Harness', 'img']
  ] as const)(
    'renders %s as a transparent 14px brand icon after the bot name',
    (agent, label, tagName) => {
      seedBots([botFixture({ id: `bot-${agent}`, name: `Bot ${agent}`, agent })])
      const container = renderSection()
      const row = container.querySelector<HTMLElement>(`[data-sidebar-bot-row="bot-${agent}"]`)!
      const icon = row.querySelector<HTMLElement>(`[data-sidebar-bot-provider-icon="${agent}"]`)

      expect(icon).not.toBeNull()
      expect(icon?.getAttribute('title')).toBe(label)
      expect(icon?.getAttribute('aria-label')).toBe(label)
      const tokens = (icon?.className ?? '').split(/\s+/).filter(Boolean)
      expect(tokens).toEqual(
        expect.arrayContaining(['size-3.5', 'shrink-0', 'bg-transparent', 'items-center'])
      )
      expect(tokens.filter((token) => /^(?:bg-card|border|shadow|rounded-md)/.test(token))).toEqual(
        []
      )

      const brand = icon?.querySelector(tagName)
      expect(brand).not.toBeNull()
      expect(brand?.getAttribute('width')).toBe('14')
      expect(brand?.getAttribute('height')).toBe('14')
    }
  )

  it('omits the icon for missing or unrecognized drivers without a placeholder', () => {
    seedBots([
      botFixture({ id: 'bot-unknown', name: 'Unknown Bot', agent: 'mystery-driver' }),
      botFixture({ id: 'bot-missing', name: 'Missing Driver', agent: undefined })
    ])
    const container = renderSection()
    for (const id of ['bot-unknown', 'bot-missing']) {
      const row = container.querySelector<HTMLElement>(`[data-sidebar-bot-row="${id}"]`)!
      const nameWrap = row.querySelector('[data-sidebar-bot-name]')?.parentElement
      expect(row.querySelector('[data-sidebar-bot-provider-icon]')).toBeNull()
      expect(nameWrap?.querySelector('svg,img')).toBeNull()
    }
  })
})
