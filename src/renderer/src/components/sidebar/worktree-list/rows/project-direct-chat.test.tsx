// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ConfirmationDialogProvider } from '@/components/dismiss/confirmation/confirmation-dialog'
import { ProjectContextPanelProvider } from '@/components/project-context/ProjectContextPanel'
import { TooltipProvider } from '@/components/ui/tooltip'
import { buildMirroredAgentTabs } from '@/runtime/web-session-tabs-sync/tab-projection/terminal-surfaces'
import type { DraftChatChoice } from '../../../../../../shared/cc-switch/cc-switch-types'
import { useAppStore } from '@/store'
import { TEST_REPO } from '@/store/repos/repo.test-fixture'
import { makeWorktree } from '@/store/slices/worktrees/worktree.test-fixture'
import { makeStructuredChatTab } from '@/store/slices/tabs/tab-group.test-fixture'
import { startNativeChatModelRoute } from '@/components/native-chat/session/options/controls/native-chat-cc-switch-start-chat'
import { chatLaunchSelection } from '@/lib/agent-session/launch/recent-chat-selection'
import { projectSessionChoices } from '@/lib/workspace/creation/project-direct-session-launch'
import {
  RepoHeaderCreateWorkspaceButton,
  RepoHeaderProjectActionsMenu
} from './repo-header-project-actions'

const begin = vi.hoisted(() => vi.fn())
vi.mock('@/lib/agent-session/structured-agent-session-provisional-tab', () => ({
  beginStructuredAgentSessionProvisionalLaunch: begin
}))
vi.mock('@/lib/workspace/activation/worktree-activation', () => ({
  activateAndRevealWorktree: vi.fn()
}))
vi.mock('@/lib/agent-session/launch/inventory/host-chat-program-acquisition', () => ({
  useChatProgramFacts: () => {}
}))
const worktree = makeWorktree({ id: `${TEST_REPO.id}::/demo`, repoId: TEST_REPO.id })
const actions = {
  getWorktreeVisibilityDefaults: () => undefined,
  onOpenRepoSettings: vi.fn(),
  onOpenWorktreeVisibility: vi.fn(),
  onCreateGroupFromRepo: vi.fn(),
  onMoveProjectToGroup: vi.fn(),
  onRemoveProjectFromGroup: vi.fn(),
  onRemoveProject: vi.fn(),
  onCreateForRepo: vi.fn()
}
beforeEach(() => {
  useAppStore.setState({
    repos: [TEST_REPO],
    worktreesByRepo: { [TEST_REPO.id]: [worktree] },
    detectedAgentIds: ['codex', 'omp', 'workbuddy', 'doubao', 'openclaw']
  })
})
afterEach(() => {
  cleanup()
  useAppStore.setState(useAppStore.getInitialState(), true)
  vi.unstubAllGlobals()
  localStorage.clear()
  begin.mockClear()
})
function pencil() {
  render(
    <TooltipProvider>
      <RepoHeaderCreateWorkspaceButton
        repo={TEST_REPO}
        label="Demo"
        onCreateForRepo={actions.onCreateForRepo}
      />
    </TooltipProvider>
  )
  return screen.getByRole('button')
}
it('opens one blank native chat directly on left click', () => {
  const button = pencil()
  fireEvent.pointerDown(button, { button: 0 })
  fireEvent.click(button)
  expect(screen.queryByRole('menu')).toBeNull()
  expect(begin).toHaveBeenCalledTimes(1)
  expect(begin.mock.calls[0][0].plan).toMatchObject({
    agent: 'codex',
    route: 'structured-native-chat',
    requestedSurface: 'chat'
  })
  expect(begin.mock.calls[0][0].plan.prompt).toBeUndefined()
})
it.each(['more', 'context'])('offers worktree and tool launchers in the %s menu', async (kind) => {
  if (kind === 'context') {
    fireEvent.contextMenu(pencil())
  } else {
    render(
      <TooltipProvider>
        <ConfirmationDialogProvider>
          <ProjectContextPanelProvider>
            <RepoHeaderProjectActionsMenu
              repo={TEST_REPO}
              label="Demo"
              projectGroups={[]}
              pinHost
              actions={actions}
            />
          </ProjectContextPanelProvider>
        </ConfirmationDialogProvider>
      </TooltipProvider>
    )
    fireEvent.pointerDown(screen.getByRole('button'), { button: 0, ctrlKey: false })
  }
  await screen.findByRole('menu')
  expect(document.querySelector('[data-repo-create-mode="new-independent-task"]')).toBeTruthy()
  fireEvent.pointerMove(document.querySelector('[data-repo-create-tools]')!, {
    pointerType: 'mouse'
  })
  await waitFor(() => expect(document.querySelector('[data-repo-create-agent]')).toBeTruthy())
  expect(
    Array.from(document.querySelectorAll('[data-repo-create-agent]'), (el) =>
      el.getAttribute('data-repo-create-agent')
    )
  ).toEqual(['codex', 'omp', 'workbuddy', 'doubao', 'openclaw'])
  expect(begin).not.toHaveBeenCalled()
  fireEvent.click(document.querySelector('[data-repo-create-mode]')!)
  await waitFor(() => expect(screen.queryAllByRole('menu')).toHaveLength(0))
})
it('retains the same tab across Codex, Antigravity and DSH and reuses the last route', async () => {
  const tab = makeStructuredChatTab({
    worktreeId: worktree.id,
    id: 'chat-tab',
    entityId: 'chat-session',
    executionHostId: 'local'
  })
  useAppStore.setState({
    unifiedTabsByWorktree: { [worktree.id]: [tab] },
    detectedAgentIds: ['codex', 'antigravity', 'dsh']
  })
  const switchDraft = async ({ agent, sessionId }: DraftChatChoice) => {
    const current = useAppStore.getState().unifiedTabsByWorktree[worktree.id]
    const projected = buildMirroredAgentTabs(
      {
        worktree: worktree.id,
        publicationEpoch: 'host',
        snapshotVersion: 1,
        activeGroupId: tab.groupId,
        activeTabId: tab.id,
        activeTabType: 'agent-session',
        tabs: [
          { type: 'agent-session', id: tab.id, sessionId, agent, title: 'Chat', isActive: true }
        ]
      },
      'local',
      new Map(),
      tab.groupId,
      0,
      current,
      1
    )
    useAppStore.setState({
      unifiedTabsByWorktree: { [worktree.id]: projected.map((row) => row.unifiedTab) }
    })
    return true
  }
  vi.stubGlobal('api', { ccSwitch: { switchDraft } })
  const route = {
    app: 'dsh' as const,
    providerId: `ccs-${'a'.repeat(64)}`,
    model: 'deepseek-v4-pro',
    effort: 'high'
  }
  for (const client of ['antigravity', 'dsh'] as const) {
    const model = client === 'dsh' ? route.model : 'gemini-3-pro'
    await startNativeChatModelRoute({
      sessionId: tab.entityId,
      hasApi: true,
      client,
      route: client === 'dsh' ? route : null,
      model,
      effort: 'high'
    })
    expect(useAppStore.getState().unifiedTabsByWorktree[worktree.id]).toMatchObject([
      { id: tab.id, entityId: tab.entityId, groupId: tab.groupId, agentSessionAgent: client }
    ])
    expect(projectSessionChoices(TEST_REPO).preferred).toBe(client)
    expect(chatLaunchSelection(client).launchOptions).toEqual({ model, effort: 'high' })
  }
  fireEvent.click(pencil())
  expect(begin.mock.calls[0][0].plan).toMatchObject({
    agent: 'dsh',
    ccSwitchRoute: route,
    launchOptions: { model: route.model, effort: 'high' }
  })
})
