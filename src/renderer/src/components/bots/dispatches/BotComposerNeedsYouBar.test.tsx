// @vitest-environment happy-dom
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Bot } from '../../../../../shared/bot-types'
import { BotComposerNeedsYouBar } from './BotComposerNeedsYouBar'
import { BotDispatchContext } from './bot-dispatches-model'

vi.mock('../use-bot-now', () => ({
  useBotNow: () => ({
    needs: [],
    quotaFallbacks: []
  })
}))

vi.mock('../items/use-bot-items', () => ({
  useBotItems: () => ({
    read: { items: [] }
  })
}))

const BOT: Bot = {
  id: 'bot-1',
  name: 'Test Bot',
  hostId: 'local',
  folder: 'repo',
  folderWorkspaceId: 'fw-1',
  agent: 'codex',
  avatar: null,
  paused: false,
  notifications: { needsPermission: true, taskComplete: true, couldNotFinish: true },
  members: [],
  slack: null,
  linear: null,
  github: null,
  chatSessionId: 'home-session',
  createdAt: 1,
  updatedAt: 1
}

afterEach(() => {
  cleanup()
})

describe('BotComposerNeedsYouBar', () => {
  it('aligns horizontally with the centered composer max-width and prevents title/button wrapping', () => {
    const { container } = render(
      <BotDispatchContext
        value={{
          running: [],
          needsYou: [
            {
              id: 'dispatch-1',
              title: 'Tavro Token 消耗诊断与优化 - 超长标题用于验证省略号截断不会挤压右侧按钮',
              createdAt: 1,
              updatedAt: 1,
              itemNeedsOwner: true,
              itemUid: 'item-1',
              dispatchId: 'dispatch-1'
            } as never
          ],
          completed: [],
          active: [],
          activeCount: 1,
          totalCount: 1
        }}
      >
        <BotComposerNeedsYouBar bot={BOT} />
      </BotDispatchContext>
    )

    const wrapper = container.querySelector<HTMLElement>('[data-bot-composer-needs-you-wrapper]')
    expect(wrapper?.className).toContain('w-full')
    expect(wrapper?.className).toContain('px-3')
    expect(wrapper?.className).toContain('sm:px-4')

    const banner = container.querySelector<HTMLElement>('[data-bot-composer-needs-you]')
    expect(banner?.className).toContain('mx-auto')
    expect(banner?.className).toContain('max-w-(--chat-content-max-width)')
    expect(banner?.className).toContain('mb-2.5')

    const row = container.querySelector<HTMLElement>('[data-bot-needs-you-item="item-1"]')
    expect(row?.className).toContain('min-w-0')
    expect(row?.querySelector('span.truncate')).not.toBeNull()
    expect(row?.querySelector('span.whitespace-nowrap')).not.toBeNull()
    expect(container.querySelector('[data-bot-needs-you-action="item-1"]')).not.toBeNull()
  })
})
