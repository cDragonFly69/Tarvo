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
  openBotDispatchItemDetail: vi.fn()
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

describe('BotHomeBanner worker status', () => {
  it('hides the badge when there is no pending or running work', () => {
    show()
    expect(document.querySelector('[data-bot-home-banner-dots]')).toBeNull()
  })

  it('shows the dispatch status with an accessible label', () => {
    show([entry('run-1', 'running')])
    const dots = document.querySelector<HTMLButtonElement>('[data-bot-home-banner-dots]')
    expect(dots).not.toBeNull()
    expect(dots?.getAttribute('aria-label')).toBe('Bot status')
    expect(dots?.textContent).toContain('Workers 1')
  })

  it('includes needs-you items that are not tied to a dispatch', () => {
    needsYouItems = 2
    show()
    const dots = document.querySelector<HTMLButtonElement>('[data-bot-home-banner-dots]')
    expect(dots?.textContent).toContain('2 awaiting approval')
    expect(dots?.getAttribute('aria-label')).toBe('Bot status')
  })

  it('merges ask counts with dispatch counts without double counting', () => {
    nowState = { needsYou: 1, working: 1 }
    needsYouItems = 1
    show([entry('needs-1', 'needs-you'), entry('run-1', 'running')])
    const dots = document.querySelector<HTMLButtonElement>('[data-bot-home-banner-dots]')
    expect(dots?.textContent).toContain('1 awaiting approval')
  })

  it('shows running work reported by the bot now view', () => {
    nowState = { needsYou: 0, working: 1 }
    show()
    const dots = document.querySelector<HTMLButtonElement>('[data-bot-home-banner-dots]')
    expect(dots?.textContent).toContain('Workers 1')
  })

  it('hides the badge while paused even with cached work', () => {
    nowState = { needsYou: 1, working: 1 }
    needsYouItems = 1
    show([entry('needs-1', 'needs-you'), entry('run-1', 'running')], true)
    expect(document.querySelector('[data-bot-home-banner-dots]')).toBeNull()
  })

  it('hides the badge when the host is offline even with cached work', () => {
    setHost('offline')
    nowState = { needsYou: 1, working: 1 }
    needsYouItems = 1
    show([entry('needs-1', 'needs-you'), entry('run-1', 'running')])
    expect(document.querySelector('[data-bot-home-banner-dots]')).toBeNull()
  })
})
