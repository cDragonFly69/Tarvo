// @vitest-environment happy-dom

import { useRef } from 'react'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { Bot } from '../../../../../shared/bot-types'
import type { BotItem } from '../../../../../shared/bots/bot-items'
import { makeTestBotItem } from '../../../../../shared/bots/bot-item.test-fixture'
import { BotItemHeader } from './BotItemHeader'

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
const SNOOZING = { snooze: vi.fn(), pick: vi.fn(), dialog: null }

function Header({ item }: { item: BotItem }): React.JSX.Element {
  const scrollRef = useRef<HTMLDivElement | null>(null)
  return (
    <TooltipProvider>
      <div ref={scrollRef}>
        <BotItemHeader
          bot={BOT}
          item={item}
          chatTitle="Home Chat"
          deleted={false}
          onStatus={vi.fn()}
          snoozing={SNOOZING}
          scrollRef={scrollRef}
        />
      </div>
    </TooltipProvider>
  )
}

afterEach(cleanup)

describe('BotItemHeader created time', () => {
  it('renders the created label before the timestamp', () => {
    render(<Header item={makeTestBotItem(1, { createdAt: Date.UTC(2026, 11, 15, 12, 0, 0) })} />)
    const label = screen.getByText('Created')
    const time = document.querySelector('time')
    expect(time).not.toBeNull()
    expect((label.compareDocumentPosition(time!) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0).toBe(
      true
    )
  })

  it('hides the created entry when the timestamp is invalid', () => {
    const { container } = render(<Header item={makeTestBotItem(1, { createdAt: Number.NaN })} />)
    expect(screen.queryByText('Created')).toBeNull()
    expect(container.querySelector('time')).toBeNull()
  })
})
