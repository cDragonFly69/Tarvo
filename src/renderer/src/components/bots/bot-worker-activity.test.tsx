// @vitest-environment happy-dom
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { countRunningBotWorkers } from '../../../../shared/bots/bot-sidebar-workspaces'
import { useLiveWorkspaceStatusMap } from './use-bot-worker-statuses'

const fake = vi.hoisted(() => ({
  state: {
    activeWorktreeId: null,
    activeWorkspaceExecutionHostId: null,
    worktreesByRepo: {
      'repo-1': [
        { id: 'wt-local', repoId: 'repo-1', hostId: 'local' },
        { id: 'wt-down', repoId: 'repo-1', hostId: 'runtime:env-down' }
      ]
    },
    detectedWorktreesByRepo: {},
    repos: [{ id: 'repo-1', path: '/tmp/repo-1', displayName: 'Repo', kind: 'git' }],
    folderWorkspaces: [],
    projectGroups: []
  },
  statuses: new Map([['env-down', { status: null, remoteControl: { state: 'closed' } }]])
}))

vi.mock('@/store', () => ({
  useAppStore: (selector: (state: unknown) => unknown) =>
    typeof selector === 'function' ? '' : undefined
}))

vi.mock('@/store/slices/runtime-status/views/use-runtime-status-view', () => ({
  useAppStoreWithHostStatuses: (selector: (state: unknown, statuses: unknown) => unknown) =>
    selector(fake.state, fake.statuses)
}))

vi.mock('@/components/sidebar/workspace-card/activity/use-worktree-activity-statuses', () => ({
  useWorktreeActivityStatuses: (ids: readonly string[]) =>
    new Map(ids.map((id) => [id, 'working' as const]))
}))

function StatusMapProbe(): React.JSX.Element {
  const statuses = useLiveWorkspaceStatusMap(['wt-local', 'wt-down'])
  return <pre data-status-map="">{JSON.stringify([...statuses.entries()])}</pre>
}

describe('Bot running worker activity sources', () => {
  afterEach(() => {
    cleanup()
  })

  it('drops workers whose remote host is disconnected', () => {
    const { container } = render(<StatusMapProbe />)
    expect(container.querySelector('[data-status-map]')?.textContent).toBe(
      JSON.stringify([['wt-local', 'working']])
    )
  })

  it('counts only running workers and zeroes paused bots', () => {
    const statuses = ['working', 'monitoring', 'active', 'done', 'inactive'] as const
    expect(countRunningBotWorkers(false, statuses)).toBe(2)
    expect(countRunningBotWorkers(true, statuses)).toBe(0)
  })
})
