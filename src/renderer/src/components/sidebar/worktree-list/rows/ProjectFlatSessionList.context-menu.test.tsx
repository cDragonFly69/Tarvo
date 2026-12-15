// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { ConfirmationDialogContext } from '@/components/dismiss/confirmation/confirmation-dialog-context'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useAppStore } from '@/store'
import { TEST_REPO } from '@/store/repos/repo.test-fixture'
import { acceptedAgentStatuses } from '@/store/slices/agent-status/status-ownership/accepted-agent-statuses'
import { makeWorktree } from '@/store/slices/worktrees/worktree.test-fixture'
import { structuredAgentSessionPaneKey } from '../../../../../../shared/agent-session/view/structured-agent-session-projection'
import type { Tab } from '../../../../../../shared/workspace-layout/tab-groups/tab-types'
import { ProjectFlatSessionList } from './ProjectFlatSessionList'

const declineConfirmation = async (): Promise<boolean> => false

afterEach(() => {
  cleanup()
  useAppStore.setState(useAppStore.getInitialState(), true)
})

it('opens the workspace context menu from a flat project session row', () => {
  const worktree = makeWorktree({ id: `${TEST_REPO.id}::/flat-sample`, repoId: TEST_REPO.id })
  const tab: Tab = {
    id: 'flat-agent-tab',
    entityId: '11111111-1111-4111-8111-111111111111',
    contentType: 'agent-session',
    agentSessionAgent: 'codex',
    worktreeId: worktree.id,
    groupId: 'group',
    executionHostId: 'local',
    label: 'Chat',
    customLabel: null,
    color: null,
    sortOrder: 0,
    createdAt: 1
  }
  const paneKey = structuredAgentSessionPaneKey(tab.id, tab.entityId)
  useAppStore.setState({
    repos: [TEST_REPO],
    worktreesByRepo: { [TEST_REPO.id]: [worktree] },
    unifiedTabsByWorktree: { [worktree.id]: [tab] },
    tabsByWorktree: {},
    agentStatusByPaneKey: acceptedAgentStatuses([
      [
        paneKey,
        {
          paneKey,
          worktreeId: worktree.id,
          agentType: 'codex',
          state: 'working',
          prompt: 'Draft a checklist',
          updatedAt: 1,
          stateStartedAt: 1,
          stateHistory: []
        }
      ]
    ])
  })
  const { container } = render(
    <ConfirmationDialogContext.Provider value={declineConfirmation}>
      <TooltipProvider>
        <ProjectFlatSessionList
          row={{
            type: 'project-sessions',
            key: `project-sessions:repo:${TEST_REPO.id}`,
            sectionKey: `repo:${TEST_REPO.id}`,
            repo: TEST_REPO,
            worktrees: [worktree],
            groupDepth: 1
          }}
        />
      </TooltipProvider>
    </ConfirmationDialogContext.Provider>
  )
  const row = container.querySelector('[data-workspace-agent-row]')
  expect(row).not.toBeNull()

  act(() => {
    fireEvent.contextMenu(row!)
  })

  const menu = within(screen.getByRole('menu'))
  expect(menu.getByRole('menuitem', { name: 'Delete Agent' })).toBeTruthy()
  expect(menu.getByRole('menuitem', { name: 'Edit Details…' })).toBeTruthy()
  expect(menu.getByRole('menuitem', { name: 'Pin' })).toBeTruthy()
})
