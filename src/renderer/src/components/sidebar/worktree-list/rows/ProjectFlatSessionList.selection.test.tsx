// @vitest-environment happy-dom

import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useAppStore } from '@/store'
import { acceptedAgentStatuses } from '@/store/slices/agent-status/status-ownership/accepted-agent-statuses'
import { structuredAgentSessionPaneKey } from '../../../../../../shared/agent-session/view/structured-agent-session-projection'
import type { AgentStatusEntry } from '../../../../../../shared/agent-status/contracts/agent-status-types'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import type { Worktree } from '../../../../../../shared/worktree/types'
import type { Tab } from '../../../../../../shared/workspace-layout/tab-groups/tab-types'
import { ProjectFlatSessionList } from './ProjectFlatSessionList'

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({ t: (_k: string, d?: string) => d ?? _k })
}))

vi.mock('@/i18n/use-translate', () => ({
  useTranslate: () => (_k: string, d?: string, opts?: Record<string, unknown>) => {
    if (!d) {
      return _k
    }
    return d.replace(/\{\{(\w+)\}\}/g, (_, key) => String(opts?.[key] ?? ''))
  }
}))

vi.mock('@/lib/bot-catalog', () => ({
  useBotsEnabled: () => false,
  useBots: () => []
}))

vi.mock('@/components/bots/use-bot-listed-worktree-identities', () => ({
  // Owned by a live Bot after hand-over; its sessions still stay under the project.
  useBotListedWorktreeIdentities: () => new Set(['local|wt-ai-test'])
}))

function makeChatTab(id: string, entityId: string, worktreeId: string, title: string): Tab {
  return {
    id,
    entityId,
    groupId: `group:${worktreeId}`,
    worktreeId,
    contentType: 'agent-session',
    title,
    customTitle: null,
    color: null,
    sortOrder: 0,
    createdAt: 1000
  } as unknown as Tab
}

function makeAgentEntry(
  tab: Tab,
  paneKey: string,
  prompt: string,
  stateStartedAt: number
): AgentStatusEntry {
  return {
    ptyId: paneKey,
    paneKey,
    tabId: tab.id,
    worktreeId: tab.worktreeId,
    agentType: 'antigravity',
    state: 'idle',
    stateStartedAt,
    stateHistory: [{ state: 'idle', startedAt: stateStartedAt }],
    startedAt: stateStartedAt,
    prompt,
    structuredHostOwned: true
  } as unknown as AgentStatusEntry
}

describe('ProjectFlatSessionList active session highlight', () => {
  const repo: Repo = {
    id: 'repo-ai-test',
    path: '/Users/test/ai_test',
    displayName: 'ai_test',
    hostId: 'local'
  } as unknown as Repo

  const worktree: Worktree = {
    id: 'wt-ai-test',
    repoId: repo.id,
    path: repo.path,
    branch: 'dragon_dev',
    displayName: 'ai_test',
    hostId: 'local',
    lastActivityAt: 3000
  } as unknown as Worktree

  const tab1 = makeChatTab('tab-1', 'session-1', worktree.id, '梳理业务架构和功能')
  const tab2 = makeChatTab('tab-2', 'session-2', worktree.id, '这个项目想要做用例系统')
  const tab3 = makeChatTab('tab-3', 'session-3', worktree.id, 'CKUP_PATH=/private/var/folders')

  const paneKey1 = structuredAgentSessionPaneKey(tab1.id, tab1.entityId)
  const paneKey2 = structuredAgentSessionPaneKey(tab2.id, tab2.entityId)
  const paneKey3 = structuredAgentSessionPaneKey(tab3.id, tab3.entityId)

  beforeEach(() => {
    const entries: [string, AgentStatusEntry][] = [
      [paneKey1, makeAgentEntry(tab1, paneKey1, '梳理业务架构和功能', 3000)],
      [paneKey2, makeAgentEntry(tab2, paneKey2, '这个项目想要做用例系统', 2000)],
      [paneKey3, makeAgentEntry(tab3, paneKey3, 'CKUP_PATH=/private/var/folders', 1000)]
    ]
    const tabsByWorktree = { [worktree.id]: [tab1, tab2, tab3] }
    useAppStore.setState({
      activeWorktreeId: worktree.id,
      activeTabType: 'agent-session',
      activeTabId: tab1.id,
      unifiedTabsByWorktree: tabsByWorktree,
      tabsByWorktree: {},
      getActiveTab: (wtId: string) => {
        const state = useAppStore.getState()
        const list = state.unifiedTabsByWorktree[wtId] ?? []
        return list.find((t) => t.id === state.activeTabId) ?? null
      },
      agentStatusByPaneKey: acceptedAgentStatuses(entries)
    })
  })

  afterEach(() => {
    cleanup()
    useAppStore.setState(useAppStore.getInitialState(), true)
  })

  function renderList() {
    return render(
      <TooltipProvider>
        <ProjectFlatSessionList
          row={{
            type: 'project-sessions',
            key: `project-sessions:repo:${repo.id}`,
            sectionKey: `repo:${repo.id}`,
            repo,
            worktrees: [worktree],
            groupDepth: 1
          }}
        />
      </TooltipProvider>
    )
  }

  function highlightedPaneKeys(container: HTMLElement): string[] {
    return Array.from(container.querySelectorAll('[data-focused-agent-pane="true"]')).map(
      (node) => node.getAttribute('data-workspace-agent-row') ?? ''
    )
  }

  it('highlights only the single active session among multiple sibling sessions in the same worktree', () => {
    const { container } = renderList()

    expect(container.querySelectorAll('[data-project-flat-session-row]').length).toBe(3)
    expect(highlightedPaneKeys(container)).toEqual([paneKey1])

    // Switch active tab within the same worktree -> highlight follows uniquely to tab2.
    act(() => {
      useAppStore.setState({ activeTabId: tab2.id })
    })
    expect(highlightedPaneKeys(container)).toEqual([paneKey2])

    // Switch to another project or Bot workspace -> none of ai_test's sessions remain highlighted.
    act(() => {
      useAppStore.setState({ activeWorktreeId: 'folder:bot-home-1', activeTabId: 'tab-bot-1' })
    })
    expect(highlightedPaneKeys(container)).toEqual([])
  })

  it('hides agent and bot icons on flat session rows while keeping the minimalistic right-side timestamp', () => {
    const { container } = renderList()
    expect(container.querySelectorAll('[data-compact-agent-avatar]')).toHaveLength(0)
    expect(container.querySelectorAll('[data-bot-owned-badge]')).toHaveLength(0)
    expect(container.querySelectorAll('[data-bot-history-badge]')).toHaveLength(0)
    expect(container.querySelectorAll('[data-compact-short-time]').length).toBe(3)

    // Entering the Bots directory view clears stale focused-session highlights in the sidebar.
    act(() => {
      useAppStore.setState({ activeView: 'bots' })
    })
    expect(highlightedPaneKeys(container)).toEqual([])
  })
})
