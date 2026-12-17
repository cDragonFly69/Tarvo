import React from 'react'
import { defineFixture } from '../../../component-fixtures/component-fixture'
import { getDefaultSettings } from '../../../../../shared/tavro-profiles/constants'
import type { Repo } from '../../../../../shared/repository/repo-types'
import SidebarHeader from './SidebarHeader'

const repos: Repo[] = [
  {
    id: 'tavro',
    path: '/Users/alice/Projects/Tavro',
    displayName: 'Tavro',
    badgeColor: '',
    addedAt: 1,
    kind: 'git',
    executionHostId: 'local'
  },
  {
    id: 'relay',
    path: '/Users/alice/Projects/Relay',
    displayName: 'Relay',
    badgeColor: '',
    addedAt: 2,
    kind: 'git',
    executionHostId: 'local'
  }
]

const settings = { ...getDefaultSettings('/Users/alice'), uiLanguage: 'zh' as const }

function ProjectsFrame(): React.JSX.Element {
  return (
    <div className="flex h-[540px] w-[292px] flex-col bg-worktree-sidebar text-worktree-sidebar-foreground">
      <SidebarHeader />
    </div>
  )
}

async function openPopover(): Promise<void> {
  const trigger = document.querySelector<HTMLButtonElement>('[data-sidebar-project-filter]')
  trigger?.click()
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const ready =
      document.querySelector('[data-project-sort-option="recent"]') !== null &&
      document.body.textContent?.includes('排序与显示') === true
    if (ready) {
      return
    }
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
}

const baseStore = {
  settings,
  repos,
  filterRepoIds: [],
  groupBy: 'repo' as const,
  sidebarBody: 'workspaces' as const,
  sortBy: 'recent' as const,
  showSleepingWorkspaces: true,
  visibleWorkspaceHostIds: null,
  workspaceHostScope: 'all' as const
}

export const multiHost = defineFixture({
  width: 360,
  store: {
    ...baseStore,
    sshTargetLabels: new Map([['nas', 'NAS']])
  },
  render: () => <ProjectsFrame />,
  interact: openPopover
})

export const singleHost = defineFixture({
  width: 360,
  store: {
    ...baseStore,
    sshTargetLabels: new Map()
  },
  render: () => <ProjectsFrame />,
  interact: openPopover
})
