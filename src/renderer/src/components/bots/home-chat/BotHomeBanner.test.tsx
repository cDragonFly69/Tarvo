// @vitest-environment happy-dom

import { cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setBotHostListing } from '@/lib/bot-catalog-snapshot'
import type { Bot } from '../../../../../shared/bot-types'
import {
  BotDispatchContext,
  groupBotDispatches,
  type BotDispatchEntry
} from '../dispatches/bot-dispatches-model'
import { BotHomeBanner } from './BotHomeBanner'
import { BotDispatchesTriggerButton } from '../dispatches/BotDispatchesDrawer'

const bot: Bot = {
  id: 'bot-1',
  name: 'Release bot',
  hostId: 'local',
  folder: 'release',
  folderWorkspaceId: 'w1',
  agent: 'codex',
  avatar: null,
  paused: false,
  permissionMode: 'ask',
  notifications: { needsPermission: true, taskComplete: true, couldNotFinish: true },
  members: [],
  slack: null,
  chatSessionId: null,
  linear: null,
  github: null,
  createdAt: 1,
  updatedAt: 1
}

let nowState = { needsYou: 0, working: 0 }
let needsYouItems = 0

vi.mock('../use-bot-now', () => ({
  useBotNow: () => ({
    needs: [],
    stoppedForSignIn: [],
    needsYou: nowState.needsYou,
    working: nowState.working
  }),
  useBotNeedsYouCount: () => needsYouItems
}))
vi.mock('@/lib/bot-catalog', () => ({
  openBotHomeTab: vi.fn(),
  useBots: () => []
}))
vi.mock('../BotRow', () => ({ openBotHomePanelFromSidebar: vi.fn() }))
vi.mock('../BotAvatar', () => ({ BotAvatar: () => <span data-testid="avatar" /> }))
vi.mock('../lazy-bot-dialogs', () => ({ LazyNewBotDialog: () => null }))
vi.mock('../dispatches/bot-dispatch-navigation', () => ({
  drillIntoBotDispatch: vi.fn(),
  openBotDispatchItemDetail: vi.fn(),
  getBotDrawerKey: (b: Bot) => `${b.hostId}:${b.id}`,
  useBotDispatchesDrawerOpen: () => false,
  setBotDispatchesDrawerOpen: vi.fn()
}))

function entry(id: string, bucket: BotDispatchEntry['bucket']): BotDispatchEntry {
  return {
    id,
    worktreeId: null,
    botId: bot.id,
    itemUid: null,
    title: `Task ${id}`,
    projectName: null,
    agentType: null,
    status: bucket === 'needs-you' ? 'permission' : bucket === 'running' ? 'working' : 'idle',
    bucket,
    summary: null,
    updatedAt: 1
  }
}

function show(entries: BotDispatchEntry[] = [], paused = false): void {
  render(
    <BotDispatchContext value={groupBotDispatches(entries)}>
      <BotHomeBanner bot={{ ...bot, paused }} />
    </BotDispatchContext>
  )
}

function setHost(state: 'live' | 'offline'): void {
  setBotHostListing({ hosts: [{ hostId: 'local', state }], updateNeeded: [] })
}

beforeEach(() => {
  nowState = { needsYou: 0, working: 0 }
  needsYouItems = 0
  setHost('live')
})

afterEach(cleanup)

describe('BotHomeBanner & unified task pill', () => {
  it('omits the duplicate worker status badge from BotHomeBanner', () => {
    nowState = { needsYou: 1, working: 2 }
    needsYouItems = 2
    show([entry('needs-1', 'needs-you'), entry('run-1', 'running')])
    expect(document.querySelector('[data-bot-home-banner-dots]')).toBeNull()
    expect(document.querySelector('[data-bot-home-banner-name]')?.textContent).toBe('Release bot')
  })

  it('renders a single unified task pill in BotDispatchesTriggerButton for running, awaiting approval, and idle states', () => {
    const { rerender } = render(
      <BotDispatchContext value={groupBotDispatches([entry('run-1', 'running')])}>
        <BotDispatchesTriggerButton bot={bot} />
      </BotDispatchContext>
    )
    const pill = () => document.querySelector<HTMLButtonElement>('[data-unified-task-pill]')
    expect(pill()?.textContent).toContain('1 tasks running')

    rerender(
      <BotDispatchContext
        value={groupBotDispatches([entry('needs-1', 'needs-you'), entry('run-1', 'running')])}
      >
        <BotDispatchesTriggerButton bot={bot} />
      </BotDispatchContext>
    )
    expect(pill()?.textContent).toContain('1 awaiting approval')

    rerender(
      <BotDispatchContext value={groupBotDispatches([])}>
        <BotDispatchesTriggerButton bot={bot} />
      </BotDispatchContext>
    )
    expect(pill()?.textContent).toContain('Background tasks (0)')
  })
})
