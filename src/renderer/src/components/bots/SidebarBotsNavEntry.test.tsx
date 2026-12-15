// @vitest-environment happy-dom
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { SidebarBotsNavEntry } from './SidebarBotsNavEntry'

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({ t: (_k: string, d?: string) => d ?? _k })
}))

vi.mock('@/i18n/use-translate', () => ({
  useTranslate: () => (_k: string, d?: string) => d ?? _k
}))

const mockBot = {
  id: 'bot-1',
  name: 'Release Bot',
  hostId: 'local',
  folderWorkspaceId: 'fw-1',
  paused: false
}
const mockHome = {
  id: 'fw-1',
  path: '/tmp/fw-1',
  name: 'Release Bot',
  hostId: 'local',
  isUnread: false
}
const mockFact = {
  own: 'working' as const,
  status: 'working' as const,
  unread: false,
  paused: false,
  attention: false,
  activeWorkerCount: 3
}

vi.mock('@/lib/bot-catalog', () => ({
  useBots: () => [mockBot],
  useBotHomeWorkspaces: () => [mockHome],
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
  useBotPreviewFacts: (rows: { bot: typeof mockBot; home: typeof mockHome }[]) =>
    rows.map((row) => ({ ...mockFact, ...row }))
}))

vi.mock('./BotRow', () => ({ openBotHomePanelFromSidebar: vi.fn() }))
vi.mock('./lazy-bot-dialogs', () => ({ LazyNewBotDialog: () => null }))
vi.mock('./BotAvatar', () => ({ BotAvatar: () => <span data-testid="bot-avatar" /> }))

describe('SidebarBotsNavEntry', () => {
  afterEach(() => {
    cleanup()
  })

  it('renders slim rows and the compact worker badge beside the working spinner', () => {
    const { container } = render(
      <TooltipProvider>
        <SidebarBotsNavEntry />
      </TooltipProvider>
    )
    const row = container.querySelector<HTMLButtonElement>('[data-sidebar-bot-row="bot-1"]')!
    expect(row.className).toContain('h-[30px]')
    expect(row.className).toContain('rounded-lg')
    expect(row.className).not.toContain('rounded-full')
    const name = row.querySelector('span.min-w-0.flex-1')
    expect(name?.className).toContain('truncate')
    expect(name?.textContent).toBe('Release Bot')
    expect(row.querySelector('[data-bot-worker-badge]')?.textContent).toBe('3')
    expect(row.querySelector('[data-bot-activity-spinner]')).not.toBeNull()
  })
})
