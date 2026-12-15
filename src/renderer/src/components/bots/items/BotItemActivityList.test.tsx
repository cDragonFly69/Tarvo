// @vitest-environment happy-dom

import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { Bot } from '../../../../../shared/bot-types'
import type { BotItemEvent } from '../../../../../shared/bots/bot-items'
import type { BotItemPendingComments } from '../../../../../shared/bots/bot-item-pending-comments'
import { makeTestBotItem } from '../../../../../shared/bots/bot-item.test-fixture'
import { BotItemActivityList } from './BotItemActivityList'

const BOT: Bot = {
  id: 'bot-1',
  name: 'Release bot',
  hostId: 'local',
  folder: 'release',
  folderWorkspaceId: 'w1',
  agent: 'claude',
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

const older: BotItemEvent = {
  id: 'e1',
  kind: 'commented',
  actor: { kind: 'owner' },
  data: { text: 'Older comment' },
  at: 1_000
}

const pending: BotItemPendingComments = {
  shown: [
    {
      event: {
        id: 'pending-1',
        kind: 'commented',
        actor: { kind: 'owner' },
        data: { text: 'Pending comment' },
        at: 2_000
      },
      paths: [],
      after: 0,
      eventId: null,
      requestId: null,
      questionId: null,
      plain: true,
      failed: false
    }
  ],
  send: vi.fn(),
  retry: vi.fn(),
  discard: vi.fn()
}

const item = makeTestBotItem(1)

function renderList(commentsOnly = false): ReturnType<typeof render> {
  return render(
    <TooltipProvider>
      <BotItemActivityList
        bot={BOT}
        item={item}
        events={[older]}
        pending={pending}
        commentsOnly={commentsOnly}
      />
    </TooltipProvider>
  )
}

function precedes(first: HTMLElement, second: HTMLElement): boolean {
  return (first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
}

afterEach(cleanup)

describe('BotItemActivityList pending comments', () => {
  it('puts pending comments first on the newest-first Activity timeline', () => {
    renderList()
    const pendingNode = screen.getByText('Pending comment')
    const olderNode = screen.getByText('Older comment')
    expect(precedes(pendingNode, olderNode)).toBe(true)
  })

  it('keeps pending comments last in the chronological Comments view', () => {
    renderList(true)
    const pendingNode = screen.getByText('Pending comment')
    const olderNode = screen.getByText('Older comment')
    expect(precedes(olderNode, pendingNode)).toBe(true)
  })
})
