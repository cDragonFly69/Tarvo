import { describe, expect, it, vi } from 'vitest'
import type { Tab } from '../../../store/types'

const botTabIds = new Set<string>()

vi.mock('@/components/bots/bot-workspace', () => ({
  isBotChatTab: (tab: Pick<Tab, 'entityId'>) => botTabIds.has(tab.entityId)
}))

import { closeMobileSessionTabInStore } from './mobile-session-tab-close'

function makeAgentTab(id: string, entityId: string): Tab {
  return {
    id,
    entityId,
    worktreeId: 'wt-1',
    contentType: 'agent-session',
    title: 'Worker',
    groupId: 'g-1',
    createdAt: 1
  } as Tab
}

describe('closeMobileSessionTabInStore', () => {
  it('closes structured agent tabs addressed by structured-agent-session- and agent-session: prefixes', () => {
    botTabIds.clear()
    const closed: string[] = []
    const store = {
      unifiedTabsByWorktree: {
        'wt-1': [
          makeAgentTab('local-tab-1', 'session-alpha'),
          makeAgentTab('local-tab-2', 'session-beta')
        ]
      },
      openFiles: [],
      closeFile: vi.fn(),
      closeUnifiedTab: vi.fn((id: string) => {
        closed.push(id)
        return id
      })
    }

    expect(
      closeMobileSessionTabInStore(store, 'wt-1', 'structured-agent-session-session-alpha')
    ).toBe(true)
    expect(closeMobileSessionTabInStore(store, 'wt-1', 'agent-session:session-beta')).toBe(true)
    expect(closed).toEqual(['local-tab-1', 'local-tab-2'])
  })

  it('never closes a Bot main chat tab via prefixed fallback match', () => {
    botTabIds.clear()
    botTabIds.add('bot-home-session')
    const store = {
      unifiedTabsByWorktree: {
        'wt-1': [makeAgentTab('local-bot-tab', 'bot-home-session')]
      },
      openFiles: [],
      closeFile: vi.fn(),
      closeUnifiedTab: vi.fn(() => 'local-bot-tab')
    }

    expect(closeMobileSessionTabInStore(store, 'wt-1', 'agent-session:bot-home-session')).toBe(
      false
    )
    expect(
      closeMobileSessionTabInStore(store, 'wt-1', 'structured-agent-session-bot-home-session')
    ).toBe(false)
    expect(store.closeUnifiedTab).not.toHaveBeenCalled()
  })
})
