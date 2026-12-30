// @vitest-environment happy-dom

import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import BotsDirectoryPage from './BotsDirectoryPage'

const mocks = vi.hoisted(() => ({
  closeBotsPage: vi.fn(),
  openBotHomeTab: vi.fn().mockResolvedValue(true),
  openBotGroup: vi.fn().mockResolvedValue(undefined),
  revealBotHome: vi.fn(),
  toastError: vi.fn()
}))

const BOT = {
  id: 'bot-1',
  name: 'Release Bot',
  hostId: 'local' as const,
  folder: 'release-bot',
  folderWorkspaceId: 'fw-bot-1',
  agent: 'codex' as const,
  avatar: null,
  paused: false,
  notifications: { needsPermission: true, taskComplete: true, couldNotFinish: true },
  members: [],
  slack: null,
  linear: null,
  github: null,
  chatSessionId: null,
  createdAt: 1,
  updatedAt: 1
}

vi.mock('@/i18n/use-translate', () => ({
  useTranslate: () => (_k: string, d?: string) => d ?? _k
}))

vi.mock('@/store', () => ({
  useAppStore: (selector: (s: { closeBotsPage: () => void }) => unknown) =>
    selector({ closeBotsPage: mocks.closeBotsPage })
}))

vi.mock('@/lib/bot-catalog', () => ({
  useBots: () => [BOT],
  useBotHomeWorkspaces: () => [
    {
      id: BOT.folderWorkspaceId,
      path: '/tmp/fw-bot-1',
      name: BOT.name,
      hostId: 'local',
      isUnread: false
    }
  ],
  openBotHomeTab: (...args: unknown[]) => mocks.openBotHomeTab(...args)
}))

vi.mock('@/lib/bot-group-list', () => ({
  useBotGroups: () => []
}))

vi.mock('@/lib/bot-group-catalog', () => ({
  openBotGroup: (...args: unknown[]) => mocks.openBotGroup(...args)
}))

vi.mock('./BotCollapsedPreview', () => ({
  useBotPreviewFacts: (rows: { bot: typeof BOT }[]) =>
    rows.map((row) => ({
      ...row,
      own: 'idle',
      status: 'idle',
      unread: false,
      paused: false,
      attention: false,
      activeWorkerCount: 0
    }))
}))

vi.mock('./BotHoverNeedsYou', () => ({
  revealBotHome: () => mocks.revealBotHome()
}))

vi.mock('sonner', () => ({
  toast: { error: (...args: unknown[]) => mocks.toastError(...args) }
}))

vi.mock('./BotAvatar', () => ({ BotAvatar: () => <span data-testid="bot-avatar" /> }))
vi.mock('./lazy-bot-dialogs', () => ({ LazyNewBotDialog: () => null }))

beforeEach(() => {
  mocks.closeBotsPage.mockClear()
  mocks.openBotHomeTab.mockReset().mockResolvedValue(true)
  mocks.openBotGroup.mockReset().mockResolvedValue(undefined)
  mocks.revealBotHome.mockClear()
  mocks.toastError.mockClear()
})

afterEach(cleanup)

describe('BotsDirectoryPage', () => {
  it('closes via Escape when no dialog or input is focused', () => {
    render(
      <TooltipProvider>
        <BotsDirectoryPage />
      </TooltipProvider>
    )
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(mocks.closeBotsPage).toHaveBeenCalledTimes(1)
  })

  it('reveals bot home on success and reports rejections via toast without closing', async () => {
    const { container } = render(
      <TooltipProvider>
        <BotsDirectoryPage />
      </TooltipProvider>
    )
    const card = container.querySelector<HTMLButtonElement>('[data-bots-directory-card="bot-1"]')!

    fireEvent.click(card)
    await waitFor(() => expect(mocks.revealBotHome).toHaveBeenCalledTimes(1))

    mocks.revealBotHome.mockClear()
    mocks.openBotHomeTab.mockRejectedValueOnce(new Error('host unreachable'))
    fireEvent.click(card)
    await waitFor(() => expect(mocks.toastError).toHaveBeenCalledTimes(1))
    expect(mocks.revealBotHome).not.toHaveBeenCalled()
    expect(mocks.closeBotsPage).not.toHaveBeenCalled()
  })
})
